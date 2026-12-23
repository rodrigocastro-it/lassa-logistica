/**
 * Rastreio automático pelo GPS: baixa o trajeto dos caminhões no Point
 * Track, cruza com as cargas despachadas no WiBi (só leitura) e grava o
 * resultado no banco próprio (tabelas rastreio_*, migração 013).
 *
 * Roda sozinho de hora em hora pros dias de ontem e hoje (ver
 * iniciarAgendamento, chamado no server.js) e pode ser rodado pra trás
 * pra montar o histórico (script src/scripts/rastreioProcessar.js ou
 * POST /api/rastreio/processar). Reprocessar o mesmo período é seguro:
 * substitui o que já tinha.
 */
const { pool } = require('../db/pg');
const { origem } = require('../config/origem');
const { listarCargasDespachadasPorPeriodo } = require('./wibiCargaService');
const { obterPosicoesDoDia } = require('./pointTrackService');
const { processarVeiculo, descartarCoordenadasGenericas, diaLocal, PARAMETROS } = require('./rastreioAlgoritmo');

const MAX_DIAS_POR_EXECUCAO = 130;
const PAUSA_ENTRE_CONSULTAS_MS = 250;

const somarDias = (dia, n) => {
    const d = new Date(`${dia}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const chavePlaca = (placa) => (placa || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();

const estado = {
    rodando: false,
    atual: null,
    ultima: null
};

/** Junta o GPS conferido na chegada (conferencia_enderecos) como coordenada candidata. */
async function acrescentarCoordenadasConferidas(cargas) {
    const codigos = [...new Set(cargas.flatMap((c) => c.vendas.map((v) => v.clCodigo)).filter(Boolean))];
    if (codigos.length === 0) return;
    const r = await pool.query(
        `SELECT wibi_cl_codigo, latitude_conferida, longitude_conferida
         FROM conferencia_enderecos
         WHERE wibi_cl_codigo = ANY($1) AND latitude_conferida IS NOT NULL AND longitude_conferida IS NOT NULL`,
        [codigos]
    );
    const porCliente = new Map(r.rows.map((x) => [x.wibi_cl_codigo, {
        lat: Number(x.latitude_conferida), lng: Number(x.longitude_conferida), origem: 'conferida'
    }]));
    for (const c of cargas) {
        for (const v of c.vendas) {
            const extra = porCliente.get(v.clCodigo);
            if (extra) v.coordenadas.push(extra);
        }
    }
}

async function gravarCargaSemRastreio(client, carga, situacao) {
    const clientes = new Set(carga.vendas.map((v) => v.clCodigo)).size;
    await client.query('DELETE FROM rastreio_cargas WHERE wibi_ca_id = $1', [carga.caId]);
    await client.query(
        `INSERT INTO rastreio_cargas (wibi_ca_id, data_entrega, placa, roteiro, status_wibi, situacao, clientes_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [carga.caId, carga.dataEntrega, carga.placa, carga.roteiroNome, carga.status, situacao, clientes]
    );
}

async function gravarResultado(client, carga, r) {
    await client.query('DELETE FROM rastreio_cargas WHERE wibi_ca_id = $1', [carga.caId]);
    await client.query(
        `INSERT INTO rastreio_cargas
            (wibi_ca_id, data_entrega, placa, roteiro, status_wibi, situacao,
             saida_base_em, saiu_da_base, retorno_base_em, em_andamento, viagens, km,
             clientes_total, visitados, nao_visitados, sem_coordenada,
             minutos_em_clientes, minutos_parado_fora, cargas_na_viagem, observacao)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
            carga.caId, carga.dataEntrega, carga.placa, carga.roteiroNome, carga.status,
            r.viagens > 0 ? 'ok' : 'sem_viagem',
            r.saidaBase, r.saiuDaBase, r.retornoBase, r.emAndamento, r.viagens, r.km,
            r.clientesTotal, r.visitados, r.naoVisitados, r.semCoordenada,
            r.minutosEmClientes, r.minutosParadoForaDeCliente, r.cargasNaViagem, r.observacao || null
        ]
    );
    for (const v of r.visitas) {
        await client.query(
            `INSERT INTO rastreio_visitas
                (wibi_ca_id, wibi_cl_codigo, cliente_nome, cidade, vd_codigos, valor_total, canceladas,
                 situacao, chegada_em, saida_em, minutos_parado, paradas, distancia_m, compartilhada, coordenada_generica,
                 latitude, longitude, coord_origem)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
            [
                carga.caId, v.clCodigo, v.clienteNome, v.cidade, v.vdCodigos, v.valorTotal, v.canceladas,
                v.situacao, v.chegada, v.saida, v.minutosParado, v.paradas, v.distanciaM, v.compartilhada, v.coordenadaGenerica,
                v.coordenada ? v.coordenada.lat.toFixed(7) : null,
                v.coordenada ? v.coordenada.lng.toFixed(7) : null,
                v.coordenada ? v.coordenada.origem || null : null
            ]
        );
    }
}

async function gravarParadas(client, placa, paradas, inicioJanela, fimJanela) {
    await client.query(
        'DELETE FROM rastreio_paradas WHERE placa = $1 AND inicio_em >= $2 AND inicio_em < $3',
        [placa, inicioJanela, fimJanela]
    );
    const dentro = paradas.filter((pa) => pa.inicio >= inicioJanela && pa.inicio < fimJanela);
    if (dentro.length === 0) return;
    await client.query(
        `INSERT INTO rastreio_paradas
            (placa, inicio_em, fim_em, minutos, latitude, longitude, ignicao_desligada, tipo, wibi_ca_id)
         SELECT $1, * FROM unnest($2::timestamptz[], $3::timestamptz[], $4::numeric[], $5::numeric[],
                                  $6::numeric[], $7::boolean[], $8::varchar[], $9::integer[])
         ON CONFLICT (placa, inicio_em) DO UPDATE SET
            fim_em = EXCLUDED.fim_em, minutos = EXCLUDED.minutos, latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude, ignicao_desligada = EXCLUDED.ignicao_desligada,
            tipo = EXCLUDED.tipo, wibi_ca_id = EXCLUDED.wibi_ca_id`,
        [
            placa,
            dentro.map((p) => p.inicio),
            dentro.map((p) => p.fim),
            dentro.map((p) => p.minutos),
            dentro.map((p) => p.lat.toFixed(7)),
            dentro.map((p) => p.lng.toFixed(7)),
            dentro.map((p) => p.ignicaoDesligada),
            dentro.map((p) => p.tipo),
            dentro.map((p) => p.caId)
        ]
    );
}

/** Baixa os dias de um veículo no Point Track. null = placa sem rastreador. */
async function baixarDias(placa, dias, log) {
    const cru = [];
    for (const dia of dias) {
        try {
            const lista = await obterPosicoesDoDia(placa, dia);
            if (lista === null) return null;
            cru.push(...lista);
            await pool.query(
                `INSERT INTO rastreio_dias (placa, data, total_posicoes, erro, processado_em)
                 VALUES ($1, $2, $3, NULL, now())
                 ON CONFLICT (placa, data) DO UPDATE SET total_posicoes = EXCLUDED.total_posicoes, erro = NULL, processado_em = now()`,
                [placa, dia, lista.length]
            );
        } catch (err) {
            log(`  ${placa} ${dia}: erro no Point Track (${err.message})`);
            await pool.query(
                `INSERT INTO rastreio_dias (placa, data, erro, processado_em) VALUES ($1, $2, $3, now())
                 ON CONFLICT (placa, data) DO UPDATE SET erro = EXCLUDED.erro, processado_em = now()`,
                [placa, dia, String(err.message).slice(0, 500)]
            );
        }
        await dormir(PAUSA_ENTRE_CONSULTAS_MS);
    }
    return cru;
}

/**
 * Processa as cargas despachadas com data de entrega entre `de` e `ate`
 * (YYYY-MM-DD). Cargas de 1 dia antes/depois também entram na disputa
 * pelas viagens (pra viagem de fronteira ir pra carga certa), mas só as do
 * período são gravadas.
 */
async function processarPeriodo(de, ate, { log = console.log } = {}) {
    const hoje = diaLocal(new Date());
    if (ate > hoje) ate = hoje;
    if (de > ate) throw new Error('Período inválido.');

    const cargasTodas = await listarCargasDespachadasPorPeriodo(somarDias(de, -1), somarDias(ate, 1));
    const genericas = descartarCoordenadasGenericas(cargasTodas);
    await acrescentarCoordenadasConferidas(cargasTodas);
    const noPeriodo = (c) => c.dataEntrega >= de && c.dataEntrega <= ate;
    const alvo = cargasTodas.filter(noPeriodo);
    log(`Rastreio ${de} a ${ate}: ${alvo.length} cargas despachadas no WiBi, ${genericas} coordenadas genéricas descartadas.`);

    const porPlaca = new Map();
    for (const c of cargasTodas) {
        const k = chavePlaca(c.placa);
        if (!porPlaca.has(k)) porPlaca.set(k, []);
        porPlaca.get(k).push(c);
    }

    const resumo = { cargas: alvo.length, ok: 0, semViagem: 0, semRastreador: 0, semPlaca: 0, veiculos: 0 };
    let n = 0;
    for (const [k, cargas] of porPlaca) {
        const doPeriodo = cargas.filter(noPeriodo);
        if (doPeriodo.length === 0) continue;
        n += 1;
        estado.atual = { ...estado.atual, veiculo: `${n}/${porPlaca.size}`, placa: cargas[0].placa };

        if (!k) {
            const client = await pool.connect();
            try {
                for (const c of doPeriodo) await gravarCargaSemRastreio(client, c, 'sem_placa');
            } finally { client.release(); }
            resumo.semPlaca += doPeriodo.length;
            continue;
        }

        const placa = cargas[0].placa;
        // Só os dias em que o veículo teve carga (mais 1 dia antes e depois).
        const dias = new Set();
        for (const c of doPeriodo) {
            for (let d = -PARAMETROS.diasAntes; d <= PARAMETROS.diasDepois; d++) {
                const dia = somarDias(c.dataEntrega, d);
                if (dia <= hoje) dias.add(dia);
            }
        }
        const diasOrdenados = [...dias].sort();
        const cru = await baixarDias(placa, diasOrdenados, log);

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            if (cru === null) {
                for (const c of doPeriodo) await gravarCargaSemRastreio(client, c, 'sem_rastreador');
                resumo.semRastreador += doPeriodo.length;
            } else {
                const r = processarVeiculo({ posicoesCruas: cru, cargas, origem });
                for (const dia of diasOrdenados) {
                    const inicio = new Date(`${dia}T00:00:00-03:00`);
                    const fim = new Date(`${somarDias(dia, 1)}T00:00:00-03:00`);
                    await gravarParadas(client, placa, r.paradas, inicio, fim);
                }
                for (const c of doPeriodo) {
                    const res = r.resultados.find((x) => x.caId === c.caId);
                    await gravarResultado(client, c, res);
                    if (res.viagens > 0) resumo.ok += 1; else resumo.semViagem += 1;
                }
                log(`  ${placa}: ${diasOrdenados.length} dias, ${r.totalPosicoes} posições, ${r.viagens.length} viagens, ${doPeriodo.length} cargas.`);
            }
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
        resumo.veiculos += 1;
    }
    log(`Rastreio ${de} a ${ate} concluído: ${JSON.stringify(resumo)}`);
    return resumo;
}

/** Executa com trava (uma execução por vez) e guarda o estado pra /status. */
async function executar(de, ate, opcoes = {}) {
    if (estado.rodando) throw new Error('Já existe um processamento em andamento.');
    const dias = Math.round((new Date(`${ate}T00:00:00Z`) - new Date(`${de}T00:00:00Z`)) / 86400000) + 1;
    if (!(dias >= 1) || dias > MAX_DIAS_POR_EXECUCAO) {
        throw new Error(`Período deve ter entre 1 e ${MAX_DIAS_POR_EXECUCAO} dias.`);
    }
    estado.rodando = true;
    estado.atual = { de, ate, inicio: new Date().toISOString() };
    try {
        const resumo = await processarPeriodo(de, ate, opcoes);
        estado.ultima = { ...estado.atual, fim: new Date().toISOString(), resumo, erro: null };
        return resumo;
    } catch (err) {
        estado.ultima = { ...estado.atual, fim: new Date().toISOString(), resumo: null, erro: err.message };
        throw err;
    } finally {
        estado.rodando = false;
        estado.atual = null;
    }
}

/**
 * Agendamento automático: de hora em hora (RASTREIO_INTERVALO_MIN)
 * reprocessa ontem e hoje -- pega a carga do dia ainda na rua e fecha a de
 * ontem quando o caminhão volta. Desliga com RASTREIO_AUTOMATICO=false.
 */
function iniciarAgendamento() {
    if (process.env.RASTREIO_AUTOMATICO === 'false') {
        console.log('Rastreio automático desligado (RASTREIO_AUTOMATICO=false).');
        return;
    }
    if (!process.env.POINTTRACK_EMAIL || !process.env.WIBI_DB_SERVER) {
        console.log('Rastreio automático não iniciado: falta configuração do Point Track ou do WiBi.');
        return;
    }
    const intervaloMin = Number(process.env.RASTREIO_INTERVALO_MIN) || 60;
    const rodar = async () => {
        if (estado.rodando) return;
        const hoje = diaLocal(new Date());
        try {
            await executar(somarDias(hoje, -1), hoje, { log: () => {} });
        } catch (err) {
            console.error('Rastreio automático falhou:', err.message);
        }
    };
    setTimeout(rodar, 60 * 1000);
    setInterval(rodar, intervaloMin * 60 * 1000);
    console.log(`Rastreio automático ligado: a cada ${intervaloMin} min (ontem e hoje).`);
}

module.exports = { processarPeriodo, executar, iniciarAgendamento, estado, somarDias };
