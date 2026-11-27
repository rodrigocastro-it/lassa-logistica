const { pool } = require('../db/pg');
const { getCargaParaAvaliacao } = require('./wibiCargaService');
const { identificarRotaPorNome } = require('./rotasConhecidasService');

/**
 * Pedido do Rodrigo em 2026-11-27: a diretoria/comercial sempre pedem em
 * cima da hora "veja a viabilidade da rota X" ou "monta o itinerário da
 * rota Y", e isso hoje exige olhar o WiBi cidade por cidade na mão. Como
 * ele mesmo notou, uma carga quase nunca é a primeira vez -- os mesmos
 * clientes tendem a se repetir -- então comparar com cargas parecidas já
 * carregadas no sistema ajuda a decidir mais rápido: será que bateu perto
 * da média de sempre? Que cliente de sempre não pediu dessa vez? Tem
 * cliente novo que nunca vimos nessa rota?
 *
 * Não tenta decidir sozinho se "vale a pena" -- isso quem decide é
 * `avaliarPorCidade` (mínimo real/desvio). Isso aqui só dá contexto
 * histórico pra quem for decidir.
 */
async function rotasDaCarga(vendas) {
    const rotaIds = new Set();
    for (const venda of vendas) {
        const rotaId = await identificarRotaPorNome(venda.cidadeNome);
        if (rotaId) rotaIds.add(rotaId);
    }
    return rotaIds;
}

async function compararComHistorico(caId, { limite = 8, maxCandidatas = 60 } = {}) {
    const atual = await getCargaParaAvaliacao(caId);
    if (!atual) return null;

    const rotaIdsAtual = await rotasDaCarga(atual.vendas);

    // Só compara com cargas que já foram carregadas no NOSSO sistema antes
    // (tabela `cargas` local) -- não dá pra escanear todo o WiBi sem
    // critério, e cargas que nunca passaram pelo app também nunca foram
    // avaliadas por aqui.
    const candidatas = await pool.query(
        `SELECT wibi_ca_id, data_entrega FROM cargas
         WHERE wibi_ca_id != $1 AND data_entrega IS NOT NULL
         ORDER BY data_entrega DESC
         LIMIT $2`,
        [caId, maxCandidatas]
    );

    const historico = [];
    for (const candidata of candidatas.rows) {
        if (historico.length >= limite) break;

        let cargaWibi;
        try {
            cargaWibi = await getCargaParaAvaliacao(candidata.wibi_ca_id);
        } catch (err) {
            console.error(`Erro ao buscar carga histórica ${candidata.wibi_ca_id} no WiBi:`, err);
            continue;
        }
        if (!cargaWibi || cargaWibi.vendas.length === 0) continue;

        const rotaIdsCandidata = await rotasDaCarga(cargaWibi.vendas);
        const temRotaEmComum = rotaIdsAtual.size > 0 && [...rotaIdsCandidata].some((id) => rotaIdsAtual.has(id));
        if (!temRotaEmComum) continue;

        historico.push({
            caId: candidata.wibi_ca_id,
            dataEntrega: cargaWibi.dataEntrega,
            vendas: cargaWibi.vendas
        });
    }

    const valorAtual = atual.vendas.reduce((acc, v) => acc + v.valorTotal, 0);
    const valoresHistorico = historico.map((h) => h.vendas.reduce((acc, v) => acc + v.valorTotal, 0));
    const valorMedioHistorico = valoresHistorico.length
        ? valoresHistorico.reduce((a, b) => a + b, 0) / valoresHistorico.length
        : null;

    // Conta em quantas cargas históricas (não quantas vendas) cada cliente apareceu.
    const frequenciaCliente = new Map();
    for (const h of historico) {
        const jaContado = new Set();
        for (const venda of h.vendas) {
            if (jaContado.has(venda.clCodigo)) continue;
            jaContado.add(venda.clCodigo);
            const info = frequenciaCliente.get(venda.clCodigo) || { nome: venda.clienteNome, vezes: 0 };
            info.vezes += 1;
            frequenciaCliente.set(venda.clCodigo, info);
        }
    }

    const clientesAtuaisUnicos = new Map();
    for (const venda of atual.vendas) {
        if (!clientesAtuaisUnicos.has(venda.clCodigo)) {
            clientesAtuaisUnicos.set(venda.clCodigo, venda);
        }
    }

    const clientesNovos = [...clientesAtuaisUnicos.values()]
        .filter((v) => !frequenciaCliente.has(v.clCodigo))
        .map((v) => ({ clCodigo: v.clCodigo, nome: v.clienteNome, cidadeNome: v.cidadeNome }));

    // "Recorrente" = apareceu em pelo menos 60% das cargas históricas comparadas.
    const limiarRecorrencia = Math.max(1, Math.ceil(historico.length * 0.6));
    const clientesRecorrentesAusentes = [...frequenciaCliente.entries()]
        .filter(([clCodigo, info]) => info.vezes >= limiarRecorrencia && !clientesAtuaisUnicos.has(clCodigo))
        .map(([clCodigo, info]) => ({ clCodigo, nome: info.nome, vezes: info.vezes }));

    return {
        caId,
        valorAtual: Number(valorAtual.toFixed(2)),
        valorMedioHistorico: valorMedioHistorico != null ? Number(valorMedioHistorico.toFixed(2)) : null,
        diferencaPercentual: valorMedioHistorico
            ? Number((((valorAtual - valorMedioHistorico) / valorMedioHistorico) * 100).toFixed(1))
            : null,
        totalCargasComparadas: historico.length,
        cargasComparadas: historico.map((h) => ({
            caId: h.caId,
            dataEntrega: h.dataEntrega,
            valorTotal: Number(h.vendas.reduce((acc, v) => acc + v.valorTotal, 0).toFixed(2))
        })),
        clientesNovos,
        clientesRecorrentesAusentes
    };
}

module.exports = { compararComHistorico };
