/**
 * Rastreio automático pelo GPS (Point Track), sem depender do motorista
 * marcar nada no app. Pedido do Rodrigo em 2026-12-23: o motorista não
 * adere ao app, então o acompanhamento da rota precisa sair só do GPS do
 * caminhão cruzado com os clientes da carga no WiBi.
 *
 * Este módulo é só a parte de cálculo, sem banco e sem rede, pra poder ser
 * testado com trajetos sintéticos (ver test/rastreioAlgoritmo.test.js).
 *
 * Formato do posicionamento confirmado rodando a API real em 2026-12-23
 * (veículo ORT-1832, dias 22/12, 03/11 e 15/09 -- cerca de 1.750 posições
 * por dia, uma a cada ~50 s, histórico disponível pelo menos desde
 * setembro): latitude/longitude em string decimal, transmissao_datahora
 * "DD/MM/YYYY HH:mm:ss" (horário local), velocidade em string, ignicao
 * booleano.
 *
 * Parâmetros abaixo são ponto de partida, NÃO foram validados com a Nina
 * ainda -- todos sobrescrevíveis por variável de ambiente.
 */
const { distanciaHaversineKm } = require('./routeOptimizer');

const num = (v, padrao) => (v != null && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : padrao);

const PARAMETROS = {
    // Velocidade (km/h) até a qual o caminhão é considerado parado.
    velocidadeParadoKmh: num(process.env.RASTREIO_VELOCIDADE_PARADO_KMH, 5),
    // Tempo mínimo (min) parado no mesmo lugar pra contar como parada --
    // abaixo disso é semáforo, lombada, manobra.
    minutosMinParada: num(process.env.RASTREIO_MINUTOS_MIN_PARADA, 3),
    // Raio (m) em que as posições de uma mesma parada podem "andar" (erro
    // normal do GPS parado, manobra no estacionamento).
    raioAgrupamentoM: num(process.env.RASTREIO_RAIO_AGRUPAMENTO_M, 150),
    // Distância máxima (m) entre a parada e a coordenada do cliente pra
    // considerar que o caminhão esteve no cliente. Mesmo valor da
    // conferência de endereço que já existe (conferenciaEnderecoService).
    raioClienteM: num(process.env.RASTREIO_RAIO_CLIENTE_M, 300),
    // Raio (m) da "cerca" da Lassa: dentro dele o caminhão está na base.
    raioBaseM: num(process.env.RASTREIO_RAIO_BASE_M, 400),
    // Parada fora da base a partir dessas horas é pernoite: separa a viagem
    // em duas (caminhão que dorme fora não vira uma viagem de 3 dias).
    horasPernoite: num(process.env.RASTREIO_HORAS_PERNOITE, 6),
    // Janela (dias) em que uma viagem pode atender a carga: até 1 dia antes
    // e 3 depois da data de entrega do WiBi (carga que fica aberta e sai
    // depois -- "carga aberta pode ficar de um dia anterior", Nina, 2026-10-09).
    diasAntes: num(process.env.RASTREIO_DIAS_ANTES, 1),
    diasDepois: num(process.env.RASTREIO_DIAS_DEPOIS, 3),
    // Coordenada repetida em tantos clientes diferentes é genérica (centro
    // da cidade, geocodificação falhou) e não serve pra dizer se o caminhão
    // passou no cliente.
    clientesCoordenadaGenerica: num(process.env.RASTREIO_CLIENTES_COORD_GENERICA, 3),
    // Viagem mais curta que isso (min) é manobra/saída rápida, ignorada.
    minutosMinViagem: num(process.env.RASTREIO_MINUTOS_MIN_VIAGEM, 15),
    // Salto entre duas posições acima dessa velocidade média (km/h) é erro
    // de GPS e não entra na soma de km.
    velocidadeMaxPlausivelKmh: num(process.env.RASTREIO_VELOCIDADE_MAX_KMH, 150)
};

const MIN = 60 * 1000;

/** "22/12/2026 14:03:10" (horário de Fortaleza, UTC-3 sem horário de verão) -> Date. */
function parseDataHoraPointTrack(texto) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(texto || '').trim());
    if (!m) return null;
    const [, d, mo, a, h, mi, s] = m;
    const data = new Date(`${a}-${mo}-${d}T${h}:${mi}:${s}-03:00`);
    return Number.isNaN(data.getTime()) ? null : data;
}

/**
 * Normaliza a lista crua da API. Aceita o item "solto" ou embrulhado
 * (Posicionamento / UltimosPosicionamento), descarta coordenada inválida,
 * ordena por horário e remove horários repetidos.
 */
function normalizarPosicoes(lista) {
    const vistas = new Set();
    const saida = [];
    for (const item of lista || []) {
        const p = item?.Posicionamento || item?.UltimosPosicionamento || item;
        const em = parseDataHoraPointTrack(p?.transmissao_datahora);
        const lat = parseFloat(p?.latitude);
        const lng = parseFloat(p?.longitude);
        if (!em || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
        const chave = em.getTime();
        if (vistas.has(chave)) continue;
        vistas.add(chave);
        saida.push({
            em,
            lat,
            lng,
            velocidade: parseFloat(p.velocidade) || 0,
            ignicao: p.ignicao === true || p.ignicao === '1' || p.ignicao === 1
        });
    }
    return saida.sort((a, b) => a.em - b.em);
}

const distM = (a, b) => distanciaHaversineKm(a.lat, a.lng, b.lat, b.lng) * 1000;

/**
 * Detecta as paradas: trechos em que o caminhão ficou parado (velocidade
 * baixa) dentro de um raio pequeno por pelo menos minutosMinParada.
 * A duração vai da primeira à última posição parada daquele lugar --
 * se o rastreador ficar sem transmitir (ignição desligada costuma
 * espaçar as transmissões), o intervalo ainda conta, porque o caminhão
 * não saiu do lugar.
 */
function detectarParadas(posicoes, parametros = PARAMETROS) {
    const paradas = [];
    let grupo = null;

    const fechar = () => {
        if (!grupo) return;
        const minutos = (grupo.fim - grupo.inicio) / MIN;
        if (minutos >= parametros.minutosMinParada) {
            const n = grupo.pontos.length;
            paradas.push({
                inicio: grupo.inicio,
                fim: grupo.fim,
                minutos: Math.round(minutos * 10) / 10,
                lat: grupo.pontos.reduce((s, p) => s + p.lat, 0) / n,
                lng: grupo.pontos.reduce((s, p) => s + p.lng, 0) / n,
                ignicaoDesligada: grupo.pontos.some((p) => !p.ignicao)
            });
        }
        grupo = null;
    };

    for (const p of posicoes) {
        const parado = p.velocidade <= parametros.velocidadeParadoKmh;
        if (parado) {
            if (grupo && distM(grupo.ancora, p) <= parametros.raioAgrupamentoM) {
                grupo.fim = p.em;
                grupo.pontos.push(p);
            } else {
                fechar();
                grupo = { ancora: p, inicio: p.em, fim: p.em, pontos: [p] };
            }
        } else if (grupo) {
            // Voltou a andar: a parada termina na última posição parada,
            // pra não somar o tempo de deslocamento.
            fechar();
        }
    }
    fechar();
    return paradas;
}

/** Soma de km entre posições consecutivas, descartando saltos impossíveis. */
function somarKm(posicoes, parametros = PARAMETROS) {
    let km = 0;
    for (let i = 1; i < posicoes.length; i++) {
        const a = posicoes[i - 1];
        const b = posicoes[i];
        const d = distanciaHaversineKm(a.lat, a.lng, b.lat, b.lng);
        const horas = (b.em - a.em) / 3600000;
        if (horas <= 0) continue;
        if (d / horas > parametros.velocidadeMaxPlausivelKmh && d > 1) continue;
        km += d;
    }
    return Math.round(km * 10) / 10;
}

/**
 * Separa o trajeto em viagens: cada saída da base (cerca da Lassa) até a
 * volta. Uma parada fora da base maior que horasPernoite também fecha a
 * viagem (pernoite fora) e a próxima começa quando o caminhão volta a
 * andar. Viagem sem volta dentro dos dados baixados fica semRetorno
 * (ainda na rua, ou faltou baixar o dia seguinte).
 */
function separarViagens(posicoes, paradas, origem, parametros = PARAMETROS) {
    const naBase = (p) => distM(p, origem) <= parametros.raioBaseM;
    const pernoites = paradas.filter((pa) => pa.minutos >= parametros.horasPernoite * 60 && !naBase(pa));

    const viagens = [];
    let atual = null;
    let ultimaNaBase = null;

    const encerrar = (fim, semRetorno, motivo) => {
        if (!atual) return;
        atual.fim = fim;
        atual.semRetorno = semRetorno;
        atual.motivoFim = motivo;
        if ((atual.fim - atual.inicio) / MIN >= parametros.minutosMinViagem) viagens.push(atual);
        atual = null;
    };

    let anterior = null;
    for (const p of posicoes) {
        // Buraco nos dados (rastreador desligado, ou dias não baixados no
        // meio): não emenda viagem de um dia com a de outro.
        if (atual && anterior && (p.em - anterior.em) > parametros.horasPernoite * 3600000) {
            encerrar(anterior.em, true, 'sem_dados');
        }
        anterior = p;
        const pernoite = pernoites.find((pa) => p.em >= pa.inicio && p.em <= pa.fim);
        if (naBase(p)) {
            if (atual) encerrar(p.em, false, 'base');
            ultimaNaBase = p;
            continue;
        }
        if (pernoite) {
            if (atual) encerrar(pernoite.inicio, false, 'pernoite');
            continue;
        }
        if (!atual) {
            // Saída da base: começa na última posição dentro da cerca (se
            // ela for recente); senão, nesta posição (dados começaram com o
            // caminhão já fora, ou saída depois de um pernoite).
            const inicio = ultimaNaBase && (p.em - ultimaNaBase.em) <= 30 * MIN ? ultimaNaBase.em : p.em;
            atual = { inicio, saiuDaBase: !!(ultimaNaBase && (p.em - ultimaNaBase.em) <= 30 * MIN), pontos: [] };
        }
        atual.pontos.push(p);
    }
    if (atual) encerrar(atual.pontos[atual.pontos.length - 1].em, true, 'sem_dados');

    return viagens.map((v) => ({
        inicio: v.inicio,
        fim: v.fim,
        saiuDaBase: v.saiuDaBase,
        semRetorno: v.semRetorno,
        motivoFim: v.motivoFim,
        km: somarKm(v.pontos, parametros),
        paradas: paradas.filter((pa) => pa.inicio >= v.inicio && pa.fim <= v.fim && !naBase(pa))
    }));
}

/**
 * Clientes de uma carga: agrupa as vendas por cliente (o mesmo cliente
 * pode ter várias notas na carga). Cada cliente pode ter mais de uma
 * coordenada candidata (cadastro do WiBi e, se existir, o GPS conferido
 * na chegada -- ver conferencia_enderecos).
 */
function clientesDaCarga(vendas) {
    const porCliente = new Map();
    for (const v of vendas) {
        const chave = v.clCodigo;
        if (!porCliente.has(chave)) {
            porCliente.set(chave, {
                clCodigo: v.clCodigo,
                clienteNome: v.clienteNome,
                cidade: v.cidade || null,
                vdCodigos: [],
                valorTotal: 0,
                canceladas: 0,
                coordenadaGenerica: false,
                coordenadas: []
            });
        }
        const c = porCliente.get(chave);
        c.vdCodigos.push(v.vdCodigo);
        c.valorTotal += Number(v.valorTotal) || 0;
        if (v.cancelada) c.canceladas += 1;
        if (v.coordenadaGenerica) c.coordenadaGenerica = true;
        for (const coord of v.coordenadas || []) {
            if (Number.isFinite(coord?.lat) && Number.isFinite(coord?.lng)
                && !c.coordenadas.some((x) => x.lat === coord.lat && x.lng === coord.lng)) {
                c.coordenadas.push(coord);
            }
        }
    }
    return [...porCliente.values()];
}

/** Coordenada do cliente mais perto de alguma das paradas (pra gravar). */
function coordenadaUsada(cliente, paradas) {
    let melhor = cliente.coordenadas[0] || null;
    let menor = Infinity;
    for (const c of cliente.coordenadas) {
        for (const pa of paradas) {
            const d = distM(pa, c);
            if (d < menor) { menor = d; melhor = c; }
        }
    }
    return melhor;
}

/** Menor distância (m) entre a parada e qualquer coordenada do cliente. */
function distanciaClienteM(parada, cliente) {
    let menor = Infinity;
    for (const c of cliente.coordenadas) menor = Math.min(menor, distM(parada, c));
    return menor;
}

/** Quantos clientes distintos da carga aparecem nas paradas da viagem. */
function contarClientesNaViagem(viagem, clientes, parametros = PARAMETROS) {
    let n = 0;
    for (const c of clientes) {
        if (c.coordenadas.length === 0) continue;
        if (viagem.paradas.some((pa) => distanciaClienteM(pa, c) <= parametros.raioClienteM)) n += 1;
    }
    return n;
}

const diaLocal = (data) => new Date(data.getTime() - 3 * 3600000).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000);

/**
 * Liga cargas e viagens do mesmo veículo. Cada carga fica com as viagens
 * em que algum cliente dela foi visitado, dentro da janela de diasAntes /
 * diasDepois da data de entrega -- e, dessas, só as de data mais próxima
 * (no empate, a viagem depois da data ganha da de antes). Assim o cliente
 * que recebe toda semana (Assaí) não puxa a viagem de outro dia, e a carga
 * que ficou aberta e saiu dias depois ainda acha a viagem dela.
 *
 * Uma viagem pode atender várias cargas: visto nos dados reais em
 * 2026-12-23, os caminhões de atacarejo (Assaí, Mix Mateus, Frangolândia)
 * levam numa viagem só cargas separadas no WiBi, e carga que sobrou de um
 * dia sai junto com a do dia seguinte. E uma carga pode ter mais de uma
 * viagem (voltou na base no meio do dia e saiu de novo).
 * `caId` é a carga principal da viagem (mais clientes visitados), usada
 * pra marcar as paradas; `caIds` são todas.
 */
function atribuirViagens(viagens, cargas, parametros = PARAMETROS) {
    const clientesPorCarga = new Map(cargas.map((c) => [c.caId, clientesDaCarga(c.vendas)]));
    const diasViagem = viagens.map((v) => diaLocal(v.inicio));
    const porViagem = viagens.map(() => []);

    for (const carga of cargas) {
        let melhores = [];
        let melhorDistancia = Infinity;
        viagens.forEach((v, i) => {
            const diferenca = diasEntre(diasViagem[i], carga.dataEntrega);
            if (diferenca < -parametros.diasAntes || diferenca > parametros.diasDepois) return;
            const casados = contarClientesNaViagem(v, clientesPorCarga.get(carga.caId), parametros);
            if (casados === 0) return;
            const distancia = diferenca < 0 ? -diferenca + 0.5 : diferenca;
            if (distancia < melhorDistancia) {
                melhorDistancia = distancia;
                melhores = [{ i, casados }];
            } else if (distancia === melhorDistancia) {
                melhores.push({ i, casados });
            }
        });
        for (const m of melhores) porViagem[m.i].push({ caId: carga.caId, casados: m.casados });
    }

    return viagens.map((v, i) => {
        const lista = porViagem[i].sort((a, b) => b.casados - a.casados || a.caId - b.caId);
        return {
            ...v,
            caId: lista.length ? lista[0].caId : null,
            caIds: lista.map((x) => x.caId),
            clientesCasados: lista.reduce((s, x) => s + x.casados, 0)
        };
    });
}

/**
 * Tira de todas as vendas as coordenadas que se repetem em vários clientes
 * diferentes (arredondadas a ~10 m): são o centro da cidade ou um chute de
 * geocodificação. Visto nos dados reais em 2026-12-23 (Viçosa do Ceará:
 * 7 clientes "visitados" pela mesma parada de 7 h). Cliente que fica sem
 * coordenada vira sem_coordenada, com coordenadaGenerica = true.
 */
function descartarCoordenadasGenericas(cargas, parametros = PARAMETROS) {
    const chave = (c) => `${c.lat.toFixed(4)},${c.lng.toFixed(4)}`;
    const clientesPorChave = new Map();
    for (const carga of cargas) {
        for (const v of carga.vendas) {
            for (const c of v.coordenadas || []) {
                const k = chave(c);
                if (!clientesPorChave.has(k)) clientesPorChave.set(k, new Set());
                clientesPorChave.get(k).add(v.clCodigo);
            }
        }
    }
    const genericas = new Set([...clientesPorChave].filter(([, cl]) => cl.size >= parametros.clientesCoordenadaGenerica).map(([k]) => k));
    for (const carga of cargas) {
        for (const v of carga.vendas) {
            const antes = (v.coordenadas || []).length;
            v.coordenadas = (v.coordenadas || []).filter((c) => !genericas.has(chave(c)));
            if (antes > 0 && v.coordenadas.length === 0) v.coordenadaGenerica = true;
        }
    }
    return genericas.size;
}

/**
 * Resultado de uma carga a partir das viagens atribuídas a ela: horário
 * de saída e volta, km, e a situação de cada cliente:
 *  - visitado: alguma parada ficou dentro do raio do cliente. Chegada é o
 *    início da primeira parada, saída o fim da última, e minutosParado a
 *    soma das paradas no cliente. Quando dois clientes ficam no mesmo
 *    lugar (mesma feira, mesmo centro), a mesma parada conta pros dois e
 *    eles ficam marcados como compartilhada.
 *  - nao_visitado: tem coordenada, mas nenhuma parada perto.
 *  - sem_coordenada: o cadastro não tem GPS, não dá pra saber.
 * Paradas da viagem que não casaram com nenhum cliente (desta carga nem
 * de outra carga que foi na mesma viagem -- `paradasEmCliente`) vão pra
 * paradasForaDeCliente (almoço, posto, ou cliente com cadastro errado).
 * Viagem dividida entre várias cargas tem km e tempo fora de cliente
 * rateados entre elas, pra soma da semana não contar em dobro.
 */
function resultadoDaCarga(carga, viagensDaCarga, parametros = PARAMETROS, paradasEmCliente = new Set()) {
    const clientes = clientesDaCarga(carga.vendas);
    const paradas = viagensDaCarga.flatMap((v) => v.paradas);
    const usadas = new Set();

    const visitas = clientes.map((c) => {
        if (c.coordenadas.length === 0) {
            return { ...c, situacao: 'sem_coordenada', chegada: null, saida: null, minutosParado: 0, paradas: 0, distanciaM: null, compartilhada: false };
        }
        const perto = paradas
            .map((pa) => ({ pa, d: distanciaClienteM(pa, c) }))
            .filter((x) => x.d <= parametros.raioClienteM);
        if (perto.length === 0) {
            const maisPerto = paradas.reduce((m, pa) => Math.min(m, distanciaClienteM(pa, c)), Infinity);
            return {
                ...c,
                coordenada: coordenadaUsada(c, paradas),
                situacao: 'nao_visitado',
                chegada: null,
                saida: null,
                minutosParado: 0,
                paradas: 0,
                distanciaM: Number.isFinite(maisPerto) ? Math.round(maisPerto) : null,
                compartilhada: false
            };
        }
        perto.forEach((x) => usadas.add(x.pa));
        return {
            ...c,
            situacao: 'visitado',
            coordenada: coordenadaUsada(c, perto.map((x) => x.pa)),
            chegada: perto.reduce((m, x) => (x.pa.inicio < m ? x.pa.inicio : m), perto[0].pa.inicio),
            saida: perto.reduce((m, x) => (x.pa.fim > m ? x.pa.fim : m), perto[0].pa.fim),
            minutosParado: Math.round(perto.reduce((s, x) => s + x.pa.minutos, 0) * 10) / 10,
            paradas: perto.length,
            distanciaM: Math.round(Math.min(...perto.map((x) => x.d))),
            paradasRef: perto.map((x) => x.pa),
            compartilhada: false
        };
    });

    // Marca as paradas que serviram a mais de um cliente.
    const contagem = new Map();
    for (const v of visitas) for (const pa of v.paradasRef || []) contagem.set(pa, (contagem.get(pa) || 0) + 1);
    for (const v of visitas) {
        v.compartilhada = (v.paradasRef || []).some((pa) => contagem.get(pa) > 1);
        delete v.paradasRef;
    }

    const foraDeCliente = paradas.filter((pa) => !usadas.has(pa) && !paradasEmCliente.has(pa));
    const foraSet = new Set(foraDeCliente);
    const divisao = (v) => Math.max(1, (v.caIds || []).length);
    const minutosFora = viagensDaCarga.reduce(
        (s, v) => s + v.paradas.filter((pa) => foraSet.has(pa)).reduce((t, pa) => t + pa.minutos, 0) / divisao(v),
        0
    );
    const ordenadas = [...viagensDaCarga].sort((a, b) => a.inicio - b.inicio);
    const primeira = ordenadas[0];
    const ultima = ordenadas[ordenadas.length - 1];

    const contar = (s) => visitas.filter((v) => v.situacao === s).length;
    return {
        caId: carga.caId,
        dataEntrega: carga.dataEntrega,
        placa: carga.placa,
        saidaBase: primeira ? primeira.inicio : null,
        saiuDaBase: primeira ? primeira.saiuDaBase : null,
        retornoBase: ultima && !ultima.semRetorno ? ultima.fim : null,
        emAndamento: !!(ultima && ultima.semRetorno),
        viagens: ordenadas.length,
        km: Math.round(ordenadas.reduce((s, v) => s + v.km / divisao(v), 0) * 10) / 10,
        cargasNaViagem: ordenadas.reduce((m, v) => Math.max(m, divisao(v)), 0),
        clientesTotal: visitas.length,
        visitados: contar('visitado'),
        naoVisitados: contar('nao_visitado'),
        semCoordenada: contar('sem_coordenada'),
        minutosEmClientes: Math.round(visitas.reduce((s, v) => s + v.minutosParado, 0) * 10) / 10,
        minutosParadoForaDeCliente: Math.round(minutosFora * 10) / 10,
        visitas,
        paradasForaDeCliente: foraDeCliente
    };
}

/**
 * Processa um veículo inteiro: posições cruas de alguns dias + as cargas
 * dele no período -> viagens, paradas e o resultado de cada carga.
 */
function processarVeiculo({ posicoesCruas, cargas, origem, parametros = PARAMETROS }) {
    const posicoes = normalizarPosicoes(posicoesCruas);
    const paradas = detectarParadas(posicoes, parametros);
    const viagens = atribuirViagens(separarViagens(posicoes, paradas, origem, parametros), cargas, parametros);
    const naBase = (pa) => distM(pa, origem) <= parametros.raioBaseM;

    // Paradas que caíram perto de algum cliente de alguma carga da viagem.
    const clientesPorCarga = new Map(cargas.map((c) => [c.caId, clientesDaCarga(c.vendas)]));
    const paradasEmCliente = new Set();
    for (const v of viagens) {
        const clientes = v.caIds.flatMap((id) => clientesPorCarga.get(id) || []);
        for (const pa of v.paradas) {
            if (clientes.some((c) => c.coordenadas.length > 0 && distanciaClienteM(pa, c) <= parametros.raioClienteM)) {
                paradasEmCliente.add(pa);
            }
        }
    }

    const resultados = cargas.map((carga) => {
        const r = resultadoDaCarga(carga, viagens.filter((v) => v.caIds.includes(carga.caId)), parametros, paradasEmCliente);
        if (r.viagens === 0) {
            const naJanela = viagens.filter((v) => {
                const d = diasEntre(diaLocal(v.inicio), carga.dataEntrega);
                return d >= -parametros.diasAntes && d <= parametros.diasDepois;
            }).length;
            const comCoordenada = r.clientesTotal - r.semCoordenada;
            r.observacao = comCoordenada === 0
                ? 'nenhum cliente da carga tem coordenada confiável'
                : naJanela === 0
                    ? 'caminhão não saiu da base perto da data da carga (ou sem dados de GPS)'
                    : `caminhão saiu ${naJanela}x perto da data, mas não parou perto de nenhum cliente da carga`;
        }
        return r;
    });

    // Classifica cada parada pra gravar: na base, em cliente, fora de
    // cliente (dentro de uma viagem de carga) ou sem carga (viagem que não
    // casou com nenhuma carga: posto, oficina, deslocamento).
    const cargaDaParada = new Map();
    for (const v of viagens) for (const pa of v.paradas) cargaDaParada.set(pa, v.caId);
    for (const pa of paradas) {
        const caId = cargaDaParada.get(pa) ?? null;
        pa.caId = caId;
        if (naBase(pa)) pa.tipo = 'base';
        else if (caId == null) pa.tipo = 'sem_carga';
        else pa.tipo = paradasEmCliente.has(pa) ? 'cliente' : 'fora_de_cliente';
    }

    return {
        totalPosicoes: posicoes.length,
        paradas,
        viagens,
        resultados
    };
}

module.exports = {
    PARAMETROS,
    parseDataHoraPointTrack,
    normalizarPosicoes,
    detectarParadas,
    separarViagens,
    somarKm,
    clientesDaCarga,
    atribuirViagens,
    resultadoDaCarga,
    processarVeiculo,
    descartarCoordenadasGenericas,
    diaLocal
};
