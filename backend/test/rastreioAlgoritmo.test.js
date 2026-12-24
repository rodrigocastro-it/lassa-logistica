// Testes do rastreio automático com trajetos sintéticos (sem banco, sem
// rede). Rodar com: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const {
    parseDataHoraPointTrack,
    normalizarPosicoes,
    detectarParadas,
    processarVeiculo,
    descartarCoordenadasGenericas
} = require('../src/services/rastreioAlgoritmo');

const ORIGEM = { lat: -3.705191, lng: -40.337928 };

// ~0,009° de latitude = ~1 km.
const ponto = (dLatKm, dLngKm) => ({ lat: ORIGEM.lat + dLatKm * 0.009, lng: ORIGEM.lng + dLngKm * 0.009 });

function fmt(date) {
    const local = new Date(date.getTime() - 3 * 3600000);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(local.getUTCDate())}/${p(local.getUTCMonth() + 1)}/${local.getUTCFullYear()} `
        + `${p(local.getUTCHours())}:${p(local.getUTCMinutes())}:${p(local.getUTCSeconds())}`;
}

/** Gera posições a cada 50 s a partir de uma lista de trechos. */
function gerarTrajeto(inicioLocal, trechos) {
    const posicoes = [];
    let t = new Date(`${inicioLocal}-03:00`).getTime();
    let atual = { ...ORIGEM };
    for (const tr of trechos) {
        const passos = Math.max(1, Math.round((tr.minutos * 60) / 50));
        for (let i = 1; i <= passos; i++) {
            let lat;
            let lng;
            let velocidade;
            if (tr.parado) {
                // pequeno ruído de GPS parado (~10 m)
                lat = atual.lat + (i % 2 ? 0.00005 : -0.00005);
                lng = atual.lng;
                velocidade = 0;
            } else {
                lat = atual.lat + ((tr.para.lat - atual.lat) * i) / passos;
                lng = atual.lng + ((tr.para.lng - atual.lng) * i) / passos;
                velocidade = 50;
            }
            t += 50 * 1000;
            posicoes.push({
                latitude: String(lat),
                longitude: String(lng),
                transmissao_datahora: fmt(new Date(t)),
                velocidade: String(velocidade),
                ignicao: !tr.parado
            });
        }
        if (!tr.parado) atual = { ...tr.para };
    }
    return posicoes;
}

test('lê o horário do Point Track como horário de Fortaleza', () => {
    const d = parseDataHoraPointTrack('22/12/2026 14:03:10');
    assert.equal(d.toISOString(), '2026-12-22T17:03:10.000Z');
    assert.equal(parseDataHoraPointTrack('lixo'), null);
});

test('normaliza, ordena e tira posição repetida ou zerada', () => {
    const lista = normalizarPosicoes([
        { latitude: '-3.7', longitude: '-40.3', transmissao_datahora: '22/12/2026 10:00:50', velocidade: '0', ignicao: false },
        { Posicionamento: { latitude: '-3.7', longitude: '-40.3', transmissao_datahora: '22/12/2026 10:00:00', velocidade: '10', ignicao: true } },
        { latitude: '-3.7', longitude: '-40.3', transmissao_datahora: '22/12/2026 10:00:00', velocidade: '10', ignicao: true },
        { latitude: '0', longitude: '0', transmissao_datahora: '22/12/2026 10:01:40' }
    ]);
    assert.equal(lista.length, 2);
    assert.ok(lista[0].em < lista[1].em);
});

test('parada curta (semáforo) não conta, parada de 10 min conta', () => {
    const cru = gerarTrajeto('2026-12-22T07:00:00', [
        { para: ponto(5, 0), minutos: 10 },
        { parado: true, minutos: 1.5 },
        { para: ponto(10, 0), minutos: 10 },
        { parado: true, minutos: 10 }
    ]);
    const paradas = detectarParadas(normalizarPosicoes(cru));
    assert.equal(paradas.length, 1);
    assert.ok(paradas[0].minutos >= 9 && paradas[0].minutos <= 10.5);
});

test('rota completa: visitas, não visitado, sem coordenada, almoço e duas cargas no mesmo dia', () => {
    const A = ponto(20, 0);
    const B = ponto(22, 3);
    const C = ponto(-30, 0); // não visitado
    const ALMOCO = ponto(15, 10);
    const E = ponto(0, 8); // cliente da 2ª carga, à tarde

    const cru = [
        ...gerarTrajeto('2026-12-22T05:00:00', [{ parado: true, minutos: 60 }]), // na base
        ...gerarTrajeto('2026-12-22T06:00:00', [
            { para: A, minutos: 30 },
            { parado: true, minutos: 45 }, // atacarejo demorado
            { para: B, minutos: 8 },
            { parado: true, minutos: 12 },
            { para: ALMOCO, minutos: 15 },
            { parado: true, minutos: 40 }, // almoço: não é cliente
            { para: ORIGEM, minutos: 30 },
            { parado: true, minutos: 60 }, // de volta na base
            { para: E, minutos: 15 },
            { parado: true, minutos: 20 },
            { para: ORIGEM, minutos: 15 },
            { parado: true, minutos: 30 }
        ])
    ];

    const venda = (caId, vd, cl, nome, p) => ({
        vdCodigo: vd, clCodigo: cl, clienteNome: nome, valorTotal: 100,
        coordenadas: p ? [p] : []
    });
    const cargas = [
        {
            caId: 1001,
            dataEntrega: '2026-12-22',
            placa: 'ABC1234',
            vendas: [
                venda(1001, 1, 10, 'Cliente A', A),
                venda(1001, 2, 10, 'Cliente A', A), // 2ª nota do mesmo cliente
                venda(1001, 3, 20, 'Cliente B', B),
                venda(1001, 4, 30, 'Cliente C', C),
                venda(1001, 5, 40, 'Cliente D', null)
            ]
        },
        {
            caId: 1002,
            dataEntrega: '2026-12-22',
            placa: 'ABC1234',
            vendas: [venda(1002, 6, 50, 'Cliente E', E)]
        }
    ];

    const r = processarVeiculo({ posicoesCruas: cru, cargas, origem: ORIGEM });
    assert.equal(r.viagens.length, 2);

    const c1 = r.resultados.find((x) => x.caId === 1001);
    assert.equal(c1.clientesTotal, 4);
    assert.equal(c1.visitados, 2);
    assert.equal(c1.naoVisitados, 1);
    assert.equal(c1.semCoordenada, 1);
    assert.ok(c1.saidaBase && c1.retornoBase);
    assert.equal(c1.emAndamento, false);
    assert.ok(c1.km > 50 && c1.km < 120, `km ${c1.km}`);

    const a = c1.visitas.find((v) => v.clCodigo === 10);
    assert.equal(a.situacao, 'visitado');
    assert.deepEqual(a.vdCodigos, [1, 2]);
    assert.ok(a.minutosParado >= 43 && a.minutosParado <= 46, `A parado ${a.minutosParado}`);
    assert.equal(c1.visitas.find((v) => v.clCodigo === 30).situacao, 'nao_visitado');
    assert.equal(c1.visitas.find((v) => v.clCodigo === 40).situacao, 'sem_coordenada');

    // almoço aparece como parada fora de cliente
    assert.equal(c1.paradasForaDeCliente.length, 1);
    assert.ok(c1.paradasForaDeCliente[0].minutos >= 38);

    const c2 = r.resultados.find((x) => x.caId === 1002);
    assert.equal(c2.visitados, 1);
    assert.ok(c2.saidaBase > c1.retornoBase);
});

test('carga ainda na rua fica em andamento, sem horário de volta', () => {
    const A = ponto(20, 0);
    const cru = gerarTrajeto('2026-12-22T06:00:00', [
        { parado: true, minutos: 10 },
        { para: A, minutos: 30 },
        { parado: true, minutos: 20 },
        { para: ponto(30, 0), minutos: 10 }
    ]);
    const r = processarVeiculo({
        posicoesCruas: cru,
        cargas: [{ caId: 7, dataEntrega: '2026-12-22', placa: 'X', vendas: [{ vdCodigo: 1, clCodigo: 1, clienteNome: 'A', coordenadas: [A] }] }],
        origem: ORIGEM
    });
    const c = r.resultados[0];
    assert.equal(c.visitados, 1);
    assert.equal(c.emAndamento, true);
    assert.equal(c.retornoBase, null);
});

test('pernoite fora da base separa a viagem e cada dia vai pra sua carga', () => {
    const A = ponto(100, 0);
    const B = ponto(110, 0);
    const cru = [
        ...gerarTrajeto('2026-12-22T06:00:00', [
            { parado: true, minutos: 10 },
            { para: A, minutos: 120 },
            { parado: true, minutos: 30 },
            { para: ponto(105, 0), minutos: 10 },
            { parado: true, minutos: 600 }, // dormiu fora
            { para: B, minutos: 10 },
            { parado: true, minutos: 30 },
            { para: ORIGEM, minutos: 130 },
            { parado: true, minutos: 10 }
        ])
    ];
    const vendaDe = (cl, p) => ({ vdCodigo: cl, clCodigo: cl, clienteNome: `C${cl}`, coordenadas: [p] });
    const r = processarVeiculo({
        posicoesCruas: cru,
        cargas: [
            { caId: 1, dataEntrega: '2026-12-22', placa: 'X', vendas: [vendaDe(1, A)] },
            { caId: 2, dataEntrega: '2026-12-23', placa: 'X', vendas: [vendaDe(2, B)] }
        ],
        origem: ORIGEM
    });
    assert.equal(r.viagens.length, 2);
    assert.equal(r.resultados.find((x) => x.caId === 1).visitados, 1);
    assert.equal(r.resultados.find((x) => x.caId === 2).visitados, 1);
    assert.equal(r.resultados.find((x) => x.caId === 2).retornoBase !== null, true);
});

test('uma viagem que atende duas cargas (atacarejo) vale pras duas, com km rateado', () => {
    const ASSAI = ponto(60, 0);
    const MIX = ponto(62, 2);
    const cru = [
        ...gerarTrajeto('2026-12-22T03:00:00', [
            { parado: true, minutos: 10 },
            { para: ASSAI, minutos: 90 },
            { parado: true, minutos: 300 }, // fila pra descarregar no Assaí
            { para: MIX, minutos: 10 },
            { parado: true, minutos: 60 },
            { para: ORIGEM, minutos: 90 },
            { parado: true, minutos: 10 }
        ]),
        ...gerarTrajeto('2026-12-24T03:00:00', [
            { parado: true, minutos: 10 },
            { para: ASSAI, minutos: 90 },
            { parado: true, minutos: 120 },
            { para: ORIGEM, minutos: 90 },
            { parado: true, minutos: 10 }
        ])
    ];
    const vendaDe = (cl, p) => ({ vdCodigo: cl, clCodigo: cl, clienteNome: `C${cl}`, coordenadas: [p] });
    const r = processarVeiculo({
        posicoesCruas: cru,
        cargas: [
            { caId: 1, dataEntrega: '2026-12-22', placa: 'X', vendas: [vendaDe(1, ASSAI)] },
            { caId: 2, dataEntrega: '2026-12-22', placa: 'X', vendas: [vendaDe(2, MIX)] },
            // carga de outro dia pro mesmo Assaí fica com a viagem do dia dela
            { caId: 3, dataEntrega: '2026-12-24', placa: 'X', vendas: [vendaDe(3, ASSAI)] }
        ],
        origem: ORIGEM
    });
    const [c1, c2, c3] = [1, 2, 3].map((id) => r.resultados.find((x) => x.caId === id));
    assert.equal(c1.visitados, 1);
    assert.equal(c2.visitados, 1);
    assert.equal(c3.viagens, 1);
    assert.ok(c3.saidaBase > c1.retornoBase);
    assert.ok(c3.visitas[0].minutosParado < 130);
    assert.equal(c1.cargasNaViagem, 2);
    assert.ok(c1.visitas[0].minutosParado >= 295);
    // a parada no Mix não é "fora de cliente" pra carga do Assaí
    assert.equal(c1.minutosParadoForaDeCliente, 0);
    assert.ok(Math.abs(c1.km - c2.km) < 0.2 && c1.km > 50, `km ${c1.km}`);
    assert.equal(r.paradas.filter((pa) => pa.tipo === 'fora_de_cliente').length, 0);
});

test('carga que ficou aberta e saiu 2 dias depois ainda acha a viagem', () => {
    const A = ponto(20, 0);
    const cru = gerarTrajeto('2026-12-24T06:00:00', [
        { parado: true, minutos: 10 },
        { para: A, minutos: 30 },
        { parado: true, minutos: 20 },
        { para: ORIGEM, minutos: 30 },
        { parado: true, minutos: 10 }
    ]);
    const r = processarVeiculo({
        posicoesCruas: cru,
        cargas: [{ caId: 9, dataEntrega: '2026-12-22', placa: 'X', vendas: [{ vdCodigo: 1, clCodigo: 1, clienteNome: 'A', coordenadas: [A] }] }],
        origem: ORIGEM
    });
    assert.equal(r.resultados[0].visitados, 1);
});

test('carga sem viagem explica o motivo', () => {
    const A = ponto(20, 0);
    const cru = gerarTrajeto('2026-12-22T06:00:00', [
        { parado: true, minutos: 10 },
        { para: ponto(-20, 0), minutos: 30 },
        { parado: true, minutos: 20 },
        { para: ORIGEM, minutos: 30 },
        { parado: true, minutos: 10 }
    ]);
    const r = processarVeiculo({
        posicoesCruas: cru,
        cargas: [{ caId: 9, dataEntrega: '2026-12-22', placa: 'X', vendas: [{ vdCodigo: 1, clCodigo: 1, clienteNome: 'A', coordenadas: [A] }] }],
        origem: ORIGEM
    });
    assert.equal(r.resultados[0].viagens, 0);
    assert.match(r.resultados[0].observacao, /saiu 1x/);
});

test('coordenada repetida em 3 ou mais clientes é descartada como genérica', () => {
    const centro = { lat: -3.5612, lng: -41.0921 };
    const proprio = { lat: -3.55, lng: -41.08 };
    const cargas = [{
        caId: 1,
        vendas: [
            { clCodigo: 1, coordenadas: [{ ...centro }] },
            { clCodigo: 2, coordenadas: [{ ...centro }] },
            { clCodigo: 3, coordenadas: [{ lat: centro.lat + 0.00001, lng: centro.lng }, { ...proprio }] },
            { clCodigo: 4, coordenadas: [{ lat: -3.4, lng: -41.0 }] }
        ]
    }];
    assert.equal(descartarCoordenadasGenericas(cargas), 1);
    const [v1, , v3, v4] = cargas[0].vendas;
    assert.equal(v1.coordenadas.length, 0);
    assert.equal(v1.coordenadaGenerica, true);
    assert.deepEqual(v3.coordenadas, [proprio]);
    assert.equal(v4.coordenadas.length, 1);
});

test('placa antiga e Mercosul são a mesma', () => {
    const { variacoesMercosul } = require('../src/services/pointTrackService');
    assert.deepEqual(variacoesMercosul('OIN8322'), ['OIN8D22']);
    assert.deepEqual(variacoesMercosul('UUL8B84'), ['UUL8184']);
    assert.deepEqual(variacoesMercosul('XYZ'), []);
});

test('placa errada no WiBi: a carga fica com o caminhão que de fato passou nos clientes', () => {
    const { analisarTrajeto, cruzarFrota } = require('../src/services/rastreioAlgoritmo');
    const A = ponto(30, 0);
    const B = ponto(31, 2);
    const OUTRO = ponto(-25, 5);
    const rota = (destino) => gerarTrajeto('2026-12-22T06:00:00', [
        { parado: true, minutos: 10 },
        { para: destino, minutos: 40 },
        { parado: true, minutos: 25 },
        { para: ORIGEM, minutos: 40 },
        { parado: true, minutos: 10 }
    ]);
    const veiculos = [
        { placa: 'PNR4402', ...analisarTrajeto(rota(OUTRO), ORIGEM) },
        { placa: 'PNU7892', ...analisarTrajeto([
            ...gerarTrajeto('2026-12-22T06:00:00', [
                { parado: true, minutos: 10 },
                { para: A, minutos: 40 },
                { parado: true, minutos: 20 },
                { para: B, minutos: 5 },
                { parado: true, minutos: 15 },
                { para: ORIGEM, minutos: 40 },
                { parado: true, minutos: 10 }
            ])
        ], ORIGEM) }
    ];
    const vendaDe = (cl, p) => ({ vdCodigo: cl, clCodigo: cl, clienteNome: `C${cl}`, coordenadas: [p] });
    const { resultados } = cruzarFrota({
        veiculos,
        cargas: [
            { caId: 1, dataEntrega: '2026-12-22', placa: 'PNR4402', vendas: [vendaDe(1, A), vendaDe(2, B)] },
            { caId: 2, dataEntrega: '2026-12-22', placa: null, vendas: [vendaDe(3, OUTRO)] }
        ],
        origem: ORIGEM
    });
    const [c1, c2] = resultados;
    assert.equal(c1.placaGps, 'PNU7892');
    assert.equal(c1.placaDivergente, true);
    assert.equal(c1.visitados, 2);
    // carga sem placa no WiBi também é achada
    assert.equal(c2.placaGps, 'PNR4402');
    assert.equal(c2.visitados, 1);
});

test('carga dividida em dois caminhões: os dois entram, cada cliente com a placa de quem passou', () => {
    const { analisarTrajeto, cruzarFrota } = require('../src/services/rastreioAlgoritmo');
    const pts = [ponto(30, 0), ponto(31, 2), ponto(-30, 0), ponto(-31, -2), ponto(-32, 0)];
    const rota = (destinos) => {
        const trechos = [{ parado: true, minutos: 10 }];
        for (const d of destinos) trechos.push({ para: d, minutos: 30 }, { parado: true, minutos: 15 });
        trechos.push({ para: ORIGEM, minutos: 40 }, { parado: true, minutos: 10 });
        return gerarTrajeto('2026-12-22T06:00:00', trechos);
    };
    const veiculos = [
        { placa: 'PNR4402', ...analisarTrajeto(rota([pts[0], pts[1]]), ORIGEM) },
        { placa: 'PNU7892', ...analisarTrajeto(rota([pts[2], pts[3], pts[4]]), ORIGEM) }
    ];
    const vendas = pts.map((p, i) => ({ vdCodigo: i, clCodigo: i, clienteNome: `C${i}`, coordenadas: [p] }));
    const { resultados: [r] } = cruzarFrota({
        veiculos,
        cargas: [{ caId: 1, dataEntrega: '2026-12-22', placa: 'PNR4402', vendas }],
        origem: ORIGEM
    });
    assert.equal(r.visitados, 5);
    assert.equal(r.placaGps, 'PNU7892'); // visitou mais clientes
    assert.deepEqual(r.outrasPlacas, ['PNR4402']);
    assert.equal(r.visitas.find((v) => v.clCodigo === 0).placa, 'PNR4402');
    assert.equal(r.visitas.find((v) => v.clCodigo === 3).placa, 'PNU7892');
});

test('caminhão fazendo a própria carga e passando perto de 2 clientes de outra não vira caminhão extra', () => {
    const { analisarTrajeto, cruzarFrota } = require('../src/services/rastreioAlgoritmo');
    const x = [ponto(30, 0), ponto(31, 2), ponto(32, 4), ponto(33, 0)];
    const y = [ponto(30, 0.1), ponto(31, 2.1), ponto(-20, 0)]; // 2 vizinhos dos clientes de X
    const rota = (destinos) => {
        const trechos = [{ parado: true, minutos: 10 }];
        for (const d of destinos) trechos.push({ para: d, minutos: 30 }, { parado: true, minutos: 15 });
        trechos.push({ para: ORIGEM, minutos: 40 }, { parado: true, minutos: 10 });
        return gerarTrajeto('2026-12-22T06:00:00', trechos);
    };
    const veiculos = [
        { placa: 'PNR4402', ...analisarTrajeto(rota([x[2], x[3]]), ORIGEM) },
        { placa: 'PNU7892', ...analisarTrajeto(rota(y), ORIGEM) }
    ];
    const vendas = (pts, base) => pts.map((p, i) => ({ vdCodigo: base + i, clCodigo: base + i, clienteNome: `C${base + i}`, coordenadas: [p] }));
    const { resultados } = cruzarFrota({
        veiculos,
        cargas: [
            { caId: 1, dataEntrega: '2026-12-22', placa: 'ORW2321', vendas: vendas(x, 10) },
            { caId: 2, dataEntrega: '2026-12-22', placa: 'PNU7892', vendas: vendas(y, 20) }
        ],
        origem: ORIGEM
    });
    const r1 = resultados.find((r) => r.caId === 1);
    assert.equal(r1.placaGps, 'PNR4402');
    assert.deepEqual(r1.outrasPlacas, []);
    assert.equal(r1.visitados, 2);
});

test('dois clientes na mesma parada: tempo em clientes da carga conta a parada uma vez', () => {
    const { analisarTrajeto, cruzarFrota } = require('../src/services/rastreioAlgoritmo');
    const a = ponto(30, 0);
    const vizinho = { lat: a.lat + 0.0005, lng: a.lng };
    const cru = gerarTrajeto('2026-12-22T06:00:00', [
        { parado: true, minutos: 10 }, { para: a, minutos: 30 }, { parado: true, minutos: 40 },
        { para: ORIGEM, minutos: 30 }, { parado: true, minutos: 10 }
    ]);
    const { resultados: [r] } = cruzarFrota({
        veiculos: [{ placa: 'PNR4402', ...analisarTrajeto(cru, ORIGEM) }],
        cargas: [{ caId: 1, dataEntrega: '2026-12-22', placa: 'PNR4402', vendas: [
            { vdCodigo: 1, clCodigo: 1, clienteNome: 'A', coordenadas: [a] },
            { vdCodigo: 2, clCodigo: 2, clienteNome: 'B', coordenadas: [vizinho] }
        ] }],
        origem: ORIGEM
    });
    assert.equal(r.visitados, 2);
    assert.ok(r.minutosEmClientes >= 38 && r.minutosEmClientes <= 42, `minutos ${r.minutosEmClientes}`);
});
