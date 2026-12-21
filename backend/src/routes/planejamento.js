const express = require('express');
const { pool } = require('../db/pg');
const { asyncHandler } = require('../middleware/asyncHandler');
const { origem } = require('../config/origem');
const {
    obterConfigCusto,
    atualizarConfigCusto,
    calcularMinimo,
    calcularCustoDesvio,
    avaliarPorCidade
} = require('../services/custoLogisticoService');
const { distanciaHaversineKm } = require('../services/routeOptimizer');
const { getCargaParaAvaliacao, listarVendasSemCarga } = require('../services/wibiCargaService');
const { listarRotas, identificarRotaPorNome, parseLocalidade } = require('../services/rotasConhecidasService');
const { compararComHistorico } = require('../services/historicoRotaService');
const { buscarViabilidadeCarga } = require('../services/memoriaClient');
const { otimizarSequencia } = require('../services/routeOptimizer');

const router = express.Router();

// Sem autenticação de motorista (uso interno da torre de controle), igual
// ao dashboard.js -- ver nota de segurança lá.

router.get('/config-custo', asyncHandler(async (req, res) => {
    res.json(await obterConfigCusto());
}));

router.put('/config-custo', asyncHandler(async (req, res) => {
    const { custoKmCaminhao, fatorIdaVolta, margemMultiplicador } = req.body;
    if ([custoKmCaminhao, fatorIdaVolta, margemMultiplicador].some((v) => v == null || isNaN(Number(v)))) {
        return res.status(400).json({ erro: 'Informe custoKmCaminhao, fatorIdaVolta e margemMultiplicador (números).' });
    }
    res.json(await atualizarConfigCusto({ custoKmCaminhao, fatorIdaVolta, margemMultiplicador }));
}));

// Calculadora: dado um ponto (lat/lng) ou uma distância direta em km,
// devolve o mínimo que a entrega (ou grupo de entregas naquele ponto)
// precisa somar pra valer a pena, considerando a rota saindo e voltando
// pra Lassa em Sobral.
router.post('/calcular-minimo', asyncHandler(async (req, res) => {
    const { latitude, longitude, distanciaKm } = req.body;
    const config = await obterConfigCusto();

    let distanciaKmIda = distanciaKm != null ? Number(distanciaKm) : null;
    if (distanciaKmIda == null && latitude != null && longitude != null) {
        distanciaKmIda = distanciaHaversineKm(origem.lat, origem.lng, Number(latitude), Number(longitude));
    }
    if (distanciaKmIda == null) {
        return res.status(400).json({ erro: 'Informe distanciaKm, ou latitude e longitude.' });
    }

    const minimo = calcularMinimo(distanciaKmIda, config);
    res.json({ distanciaKmIda: Number(distanciaKmIda.toFixed(2)), minimo: Number(minimo.toFixed(2)), config });
}));

// Calculadora de desvio: quanto a mais custa (em km e em R$) incluir um
// ponto B numa rota que já vai de A até C direto.
router.post('/calcular-desvio', asyncHandler(async (req, res) => {
    const { pontoA, pontoB, pontoC } = req.body;
    if (!pontoA || !pontoB || !pontoC) {
        return res.status(400).json({ erro: 'Informe pontoA, pontoB e pontoC, cada um com {lat, lng}.' });
    }
    const config = await obterConfigCusto();
    const desvioKm = calcularCustoDesvio(pontoA, pontoB, pontoC);
    const custoDesvio = calcularMinimo(desvioKm, config);
    res.json({ desvioKm: Number(desvioKm.toFixed(2)), custoDesvio: Number(custoDesvio.toFixed(2)), config });
}));

// O pedido real do Rodrigo (2026-10-17): em vez de só uma calculadora manual,
// pegar a carga pelo número e já mostrar, cidade por cidade, se o valor
// total bateu o mínimo -- a mesma conta que a Jacineuda/Erileila fazem hoje
// na mão, só que automática.
router.get('/avaliar-carga/:caId', asyncHandler(async (req, res) => {
    const caId = parseInt(req.params.caId, 10);
    if (!Number.isInteger(caId)) {
        return res.status(400).json({ erro: 'Número de carga inválido.' });
    }

    try {
        const carga = await getCargaParaAvaliacao(caId);
        if (!carga) {
            return res.status(404).json({ erro: `Carga ${caId} não encontrada no WiBi.` });
        }
        const config = await obterConfigCusto();
        const cidades = await avaliarPorCidade(carga.vendas, config, origem);
        res.json({
            caId: carga.caId,
            status: carga.status,
            dataEntrega: carga.dataEntrega,
            roteiroNome: carga.roteiroNome,
            cidades
        });
    } catch (err) {
        console.error('Erro ao avaliar carga:', err);
        res.status(502).json({ erro: 'Falha ao consultar o WiBi.' });
    }
}));

// Pedido do Rodrigo em 2026-11-27: comparar a carga atual com cargas
// anteriores parecidas (mesma rota) já carregadas no sistema -- ajuda a
// decidir rápido quando a diretoria pede "viabilidade" em cima da hora,
// mostrando se o valor bateu perto da média de sempre, que cliente de
// sempre não pediu dessa vez e que cliente é novo nessa rota.
router.get('/comparar-historico/:caId', asyncHandler(async (req, res) => {
    const caId = parseInt(req.params.caId, 10);
    if (!Number.isInteger(caId)) {
        return res.status(400).json({ erro: 'Número de carga inválido.' });
    }

    try {
        const comparacao = await compararComHistorico(caId);
        if (!comparacao) {
            return res.status(404).json({ erro: `Carga ${caId} não encontrada no WiBi.` });
        }
        res.json(comparacao);
    } catch (err) {
        console.error('Erro ao comparar carga com histórico:', err);
        res.status(502).json({ erro: 'Falha ao consultar o WiBi.' });
    }
}));

// O OUTRO pedido do Rodrigo em 2026-11-27: "faz aí o itinerário da rota X"
// sem precisar primeiro montar uma carga com número no WiBi. Usa as
// vendas já lançadas e ainda sem carga nenhuma (ver
// wibiCargaService.listarVendasSemCarga), filtra pelas que pertencem à
// rota pedida e já devolve: se compensa mandar (mesma lógica de sempre,
// avaliarPorCidade) + uma sugestão de itinerário (sequência otimizada,
// mesmo otimizador usado quando o motorista carrega uma carga de verdade).
//
// Isso NÃO cria carga nenhuma no WiBi nem aqui -- é só uma prévia pra
// decidir rápido. Quem decidir mandar monta a carga de verdade no WiBi
// depois, do jeito de sempre.
router.get('/avaliar-rota/:rotaId', asyncHandler(async (req, res) => {
    const rotaId = parseInt(req.params.rotaId, 10);
    if (!Number.isInteger(rotaId)) {
        return res.status(400).json({ erro: 'Id de rota inválido.' });
    }

    const hoje = new Date();
    const dataInicioPadrao = new Date(hoje.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const dataFimPadrao = new Date(hoje.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const dataInicio = req.query.dataInicio || dataInicioPadrao;
    const dataFim = req.query.dataFim || dataFimPadrao;

    try {
        const todasVendasSemCarga = await listarVendasSemCarga({ dataInicio, dataFim });

        const vendasDaRota = [];
        for (const venda of todasVendasSemCarga) {
            const rotaIdDaVenda = await identificarRotaPorNome(venda.cidadeNome);
            if (rotaIdDaVenda === rotaId) vendasDaRota.push(venda);
        }

        if (vendasDaRota.length === 0) {
            return res.json({
                rotaId,
                periodo: { dataInicio, dataFim },
                totalVendasPendentes: 0,
                avaliacao: [],
                itinerario: [],
                aviso: 'Nenhuma venda pendente (ainda sem carga) encontrada pra essa rota nesse período.'
            });
        }

        const config = await obterConfigCusto();
        const avaliacao = await avaliarPorCidade(vendasDaRota, config, origem);

        const paradasParaOtimizar = vendasDaRota.map((v) => ({
            wibiVdCodigo: v.vdCodigo,
            clienteNome: v.clienteNome,
            cidadeNome: v.cidadeNome,
            latitude: v.latitude,
            longitude: v.longitude
        }));
        const itinerario = origem.lat != null && origem.lng != null
            ? otimizarSequencia(origem, paradasParaOtimizar)
            : paradasParaOtimizar.map((p, idx) => ({ ...p, sequencia: idx + 1, distanciaKm: null }));

        res.json({
            rotaId,
            periodo: { dataInicio, dataFim },
            totalVendasPendentes: vendasDaRota.length,
            avaliacao,
            itinerario
        });
    } catch (err) {
        console.error('Erro ao avaliar rota por vendas pendentes:', err);
        res.status(502).json({ erro: 'Falha ao consultar o WiBi.' });
    }
}));

// Viabilidade de carga de verdade -- não reimplementada aqui, chama o
// lassa-painel-comercial-bd (decisão confirmada com o Rodrigo em
// 2026-11-27): compara por CLIENTE em comum com cargas parecidas (mais
// preciso que por cidade), usa a rota oficial do WiBi (t_roteiro) e já
// cruza com os fatos extraídos do WhatsApp por cidade. Ver memoriaClient.js
// pra configuração (MEMORIA_API_URL/MEMORIA_API_TOKEN) e o que acontece se
// o outro serviço não estiver configurado/disponível.
router.get('/viabilidade/:caId', asyncHandler(async (req, res) => {
    const caId = parseInt(req.params.caId, 10);
    if (!Number.isInteger(caId)) {
        return res.status(400).json({ erro: 'Número de carga inválido.' });
    }
    const anteriores = req.query.anteriores ? parseInt(req.query.anteriores, 10) : undefined;

    const resultado = await buscarViabilidadeCarga(caId, { anteriores });
    if (!resultado) {
        return res.status(503).json({
            erro: 'Não consegui consultar a viabilidade (painel comercial não configurado ou fora do ar). Configure MEMORIA_API_URL/MEMORIA_API_TOKEN em backend/.env.'
        });
    }
    if (resultado.error) {
        return res.status(404).json({ erro: resultado.error });
    }
    res.json(resultado);
}));

// Pedido do Rodrigo em 2026-11-30 (rota do litoral/leste, carga 28339):
// depois de combinar com a Roberta (comercial) quais cidades ficam e quais
// saem da rota por WhatsApp, ele precisa ver quantos clientes/pedidos
// sobraram em CADA cidade confirmada, pra dividir isso nos dias da viagem
// (sai terça, volta quinta) -- e sem contar cliente "SUPERMERCADO MÃE
// RAINHA" (ela pediu pra tirar esse cliente à parte, além das cidades que
// já saíram da rota).
//
// Não inventa nenhuma cidade/cliente: usa a MESMA consulta de sempre
// (getCargaParaAvaliacao, que já exclui venda cancelada) e só filtra/agrupa
// em cima do que o WiBi devolver de verdade pra essa carga.
function normalizarTexto(txt) {
    return (txt || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .trim();
}

router.get('/carga-por-cidade/:caId', asyncHandler(async (req, res) => {
    const caId = parseInt(req.params.caId, 10);
    if (!Number.isInteger(caId)) {
        return res.status(400).json({ erro: 'Número de carga inválido.' });
    }

    const cidadesFiltroMap = new Map(
        (req.query.cidades || '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
            .map((c) => [normalizarTexto(c), c])
    );
    const excluirClienteFiltro = (req.query.excluirCliente === undefined ? 'MAE RAINHA' : req.query.excluirCliente)
        .split(',')
        .map((c) => normalizarTexto(c))
        .filter(Boolean);

    try {
        const carga = await getCargaParaAvaliacao(caId);
        if (!carga) {
            return res.status(404).json({ erro: `Carga ${caId} não encontrada no WiBi.` });
        }

        const porCidade = new Map();
        const excluidosPorCliente = [];
        const excluidosPorCidade = [];

        for (const venda of carga.vendas) {
            const clienteNorm = normalizarTexto(venda.clienteNome);

            const bateExclusaoCliente = excluirClienteFiltro.some((termo) => clienteNorm.includes(termo));
            if (bateExclusaoCliente) {
                excluidosPorCliente.push(venda);
                continue;
            }

            // O WiBi guarda muitos clientes num distrito no formato
            // "Distrito (Cidade)" ou "Distrito(Cidade)" -- pra não sub-contar
            // cliente de cidade confirmada só porque o nome bruto não bate
            // igualzinho, usa a mesma lógica de parsing do
            // rotasConhecidasService (município/cidade-mãe tem prioridade).
            const { core, parent } = parseLocalidade(venda.cidadeNome);
            const cidadeChave = parent || core;
            const cidadeChaveNorm = normalizarTexto(cidadeChave);

            let cidadeLabel = cidadeChave;
            if (cidadesFiltroMap.size > 0) {
                if (!cidadesFiltroMap.has(cidadeChaveNorm)) {
                    excluidosPorCidade.push(venda);
                    continue;
                }
                cidadeLabel = cidadesFiltroMap.get(cidadeChaveNorm);
            }

            if (!porCidade.has(cidadeLabel)) {
                porCidade.set(cidadeLabel, { cidadeNome: cidadeLabel, totalClientes: 0, totalValor: 0, clientes: [] });
            }
            const grupo = porCidade.get(cidadeLabel);
            grupo.totalClientes += 1;
            grupo.totalValor += venda.valorTotal;
            grupo.clientes.push({
                vdCodigo: venda.vdCodigo,
                clCodigo: venda.clCodigo,
                clienteNome: venda.clienteNome,
                distrito: parent ? core : null,
                valorTotal: venda.valorTotal,
                endereco: venda.endereco
            });
        }

        const cidades = Array.from(porCidade.values()).sort((a, b) => b.totalClientes - a.totalClientes);

        res.json({
            caId: carga.caId,
            status: carga.status,
            dataEntrega: carga.dataEntrega,
            roteiroNome: carga.roteiroNome,
            totalClientesConsiderados: cidades.reduce((s, c) => s + c.totalClientes, 0),
            totalValorConsiderado: Number(cidades.reduce((s, c) => s + c.totalValor, 0).toFixed(2)),
            cidades,
            excluidosPorCliente: excluidosPorCliente.map((v) => ({ clienteNome: v.clienteNome, cidadeNome: v.cidadeNome, valorTotal: v.valorTotal })),
            excluidosPorCidade: excluidosPorCidade.map((v) => ({ clienteNome: v.clienteNome, cidadeNome: v.cidadeNome, valorTotal: v.valorTotal }))
        });
    } catch (err) {
        console.error('Erro ao agrupar carga por cidade:', err);
        res.status(502).json({ erro: 'Falha ao consultar o WiBi.' });
    }
}));

router.get('/rotas-conhecidas', asyncHandler(async (req, res) => {
    res.json(await listarRotas());
}));

router.get('/regioes', asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT * FROM regioes_cronograma ORDER BY dia_semana, nome_regiao');
    res.json(result.rows);
}));

router.post('/regioes', asyncHandler(async (req, res) => {
    const { nomeRegiao, diaSemana } = req.body;
    if (!nomeRegiao || diaSemana == null) {
        return res.status(400).json({ erro: 'Informe nomeRegiao e diaSemana (0=domingo..6=sábado).' });
    }
    const result = await pool.query(
        'INSERT INTO regioes_cronograma (nome_regiao, dia_semana) VALUES ($1, $2) RETURNING *',
        [nomeRegiao, diaSemana]
    );
    res.status(201).json(result.rows[0]);
}));

router.patch('/regioes/:id', asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { nomeRegiao, diaSemana, ativo } = req.body;
    const result = await pool.query(
        `UPDATE regioes_cronograma
         SET nome_regiao = COALESCE($1, nome_regiao),
             dia_semana = COALESCE($2, dia_semana),
             ativo = COALESCE($3, ativo)
         WHERE id = $4
         RETURNING *`,
        [nomeRegiao ?? null, diaSemana ?? null, ativo ?? null, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ erro: 'Região não encontrada.' });
    res.json(result.rows[0]);
}));

router.delete('/regioes/:id', asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    await pool.query('DELETE FROM regioes_cronograma WHERE id = $1', [id]);
    res.status(204).send();
}));

module.exports = router;
