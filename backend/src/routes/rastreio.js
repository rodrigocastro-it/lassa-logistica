/**
 * Rastreio automático pelo GPS (ver services/rastreioService.js).
 * Leitura pra torre de controle e pro painel comercial (relatório semanal
 * e marco zero da logística) -- mesmo padrão sem login do /dashboard (uso
 * interno).
 */
const express = require('express');
const { pool } = require('../db/pg');
const { executar, estado, somarDias } = require('../services/rastreioService');
const { diaLocal, PARAMETROS } = require('../services/rastreioAlgoritmo');
const { asyncHandler } = require('../middleware/asyncHandler');

const router = express.Router();
const DATA = /^\d{4}-\d{2}-\d{2}$/;

function periodo(req, res, diasPadrao = 7) {
    const hoje = diaLocal(new Date());
    const ate = req.query.ate || hoje;
    const de = req.query.de || somarDias(ate, -(diasPadrao - 1));
    if (!DATA.test(de) || !DATA.test(ate) || de > ate) {
        res.status(400).json({ erro: 'Use de=AAAA-MM-DD e ate=AAAA-MM-DD.' });
        return null;
    }
    return { de, ate };
}

// Uma linha por carga no período.
router.get('/cargas', asyncHandler(async (req, res) => {
    const p = periodo(req, res);
    if (!p) return;
    const r = await pool.query(
        `SELECT wibi_ca_id, to_char(data_entrega, 'YYYY-MM-DD') AS data_entrega, placa, placa_gps, outras_placas, roteiro, status_wibi, situacao,
                saida_base_em, saiu_da_base, retorno_base_em, em_andamento, viagens, km,
                clientes_total, visitados, nao_visitados, sem_coordenada,
                minutos_em_clientes, minutos_parado_fora, cargas_na_viagem,
                ROUND(EXTRACT(EPOCH FROM (retorno_base_em - saida_base_em)) / 3600.0, 1) AS horas_rota,
                processado_em
         FROM rastreio_cargas
         WHERE data_entrega BETWEEN $1 AND $2
         ORDER BY data_entrega, wibi_ca_id`,
        [p.de, p.ate]
    );
    res.json(r.rows);
}));

// Detalhe de uma carga: cada cliente e as paradas fora de cliente.
router.get('/cargas/:caId', asyncHandler(async (req, res) => {
    const caId = parseInt(req.params.caId, 10);
    const carga = await pool.query(
        `SELECT *, to_char(data_entrega, 'YYYY-MM-DD') AS data_entrega FROM rastreio_cargas WHERE wibi_ca_id = $1`,
        [caId]
    );
    if (carga.rows.length === 0) return res.status(404).json({ erro: 'Carga ainda não processada pelo rastreio.' });
    const visitas = await pool.query(
        `SELECT wibi_cl_codigo, cliente_nome, cidade, vd_codigos, valor_total, canceladas, situacao, placa,
                chegada_em, saida_em, minutos_parado, paradas, distancia_m, compartilhada
         FROM rastreio_visitas WHERE wibi_ca_id = $1
         ORDER BY chegada_em NULLS LAST, cliente_nome`,
        [caId]
    );
    const paradas = await pool.query(
        `SELECT inicio_em, fim_em, minutos, latitude, longitude, ignicao_desligada, tipo
         FROM rastreio_paradas WHERE wibi_ca_id = $1 ORDER BY inicio_em`,
        [caId]
    );
    res.json({ ...carga.rows[0], visitas: visitas.rows, paradas: paradas.rows });
}));

// Indicadores por semana (segunda a domingo) -- base do marco zero.
router.get('/indicadores', asyncHandler(async (req, res) => {
    const p = periodo(req, res, 56);
    if (!p) return;
    const r = await pool.query(
        `WITH c AS (
            SELECT * FROM rastreio_cargas WHERE data_entrega BETWEEN $1 AND $2
         ), v AS (
            SELECT v.*, c.data_entrega FROM rastreio_visitas v JOIN c USING (wibi_ca_id)
            WHERE c.situacao = 'ok'
         )
         SELECT to_char(date_trunc('week', c.data_entrega), 'YYYY-MM-DD') AS semana,
                COUNT(*) AS cargas,
                COUNT(*) FILTER (WHERE c.situacao = 'ok') AS cargas_rastreadas,
                COUNT(*) FILTER (WHERE c.situacao <> 'ok') AS cargas_sem_rastreio,
                SUM(c.km) FILTER (WHERE c.situacao = 'ok') AS km,
                ROUND(AVG(EXTRACT(EPOCH FROM (c.retorno_base_em - c.saida_base_em)) / 3600.0)
                      FILTER (WHERE c.retorno_base_em IS NOT NULL AND c.saiu_da_base), 1) AS horas_rota_media,
                to_char(make_interval(secs => AVG(EXTRACT(EPOCH FROM (c.saida_base_em AT TIME ZONE 'America/Fortaleza')::time))
                      FILTER (WHERE c.saiu_da_base)), 'HH24:MI') AS saida_media,
                SUM(c.clientes_total) FILTER (WHERE c.situacao = 'ok') AS clientes,
                SUM(c.visitados) FILTER (WHERE c.situacao = 'ok') AS visitados,
                SUM(c.nao_visitados) FILTER (WHERE c.situacao = 'ok') AS nao_visitados,
                SUM(c.sem_coordenada) FILTER (WHERE c.situacao = 'ok') AS sem_coordenada,
                ROUND(100.0 * SUM(c.visitados) FILTER (WHERE c.situacao = 'ok')
                      / NULLIF(SUM(c.visitados + c.nao_visitados) FILTER (WHERE c.situacao = 'ok'), 0), 1) AS pct_visitados,
                ROUND(SUM(c.minutos_em_clientes) FILTER (WHERE c.situacao = 'ok') / 60.0, 1) AS horas_em_clientes,
                ROUND(SUM(c.minutos_parado_fora) FILTER (WHERE c.situacao = 'ok') / 60.0, 1) AS horas_paradas_fora_de_cliente
         FROM c
         GROUP BY 1
         ORDER BY 1`,
        [p.de, p.ate]
    );
    const tempo = await pool.query(
        `SELECT to_char(date_trunc('week', c.data_entrega), 'YYYY-MM-DD') AS semana,
                ROUND(AVG(v.minutos_parado), 1) AS minutos_medio_por_cliente,
                ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY v.minutos_parado)::numeric, 1) AS minutos_mediana_por_cliente,
                COUNT(*) FILTER (WHERE v.minutos_parado >= 40) AS visitas_40min_ou_mais
         FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
         WHERE c.data_entrega BETWEEN $1 AND $2 AND c.situacao = 'ok' AND v.situacao = 'visitado'
         GROUP BY 1`,
        [p.de, p.ate]
    );
    const porSemana = new Map(tempo.rows.map((x) => [x.semana, x]));
    res.json({
        de: p.de,
        ate: p.ate,
        parametros: PARAMETROS,
        semanas: r.rows.map((x) => ({ ...x, ...(porSemana.get(x.semana) || {}) }))
    });
}));

// Ranking de clientes por tempo parado (onde o caminhão mais perde tempo)
// e por vezes não visitado.
router.get('/clientes', asyncHandler(async (req, res) => {
    const p = periodo(req, res, 56);
    if (!p) return;
    const minVisitas = Math.max(1, parseInt(req.query.min_visitas, 10) || 2);
    const r = await pool.query(
        `SELECT v.wibi_cl_codigo, MAX(v.cliente_nome) AS cliente_nome, MAX(v.cidade) AS cidade,
                COUNT(*) AS cargas,
                COUNT(*) FILTER (WHERE v.situacao = 'visitado') AS visitas,
                COUNT(*) FILTER (WHERE v.situacao = 'nao_visitado') AS nao_visitado,
                ROUND(AVG(v.minutos_parado) FILTER (WHERE v.situacao = 'visitado'), 1) AS minutos_medio,
                MAX(v.minutos_parado) AS minutos_maximo,
                ROUND(SUM(v.minutos_parado) / 60.0, 1) AS horas_total,
                BOOL_OR(v.compartilhada) AS tem_vizinho
         FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
         WHERE c.data_entrega BETWEEN $1 AND $2 AND c.situacao = 'ok'
         GROUP BY v.wibi_cl_codigo
         HAVING COUNT(*) >= $3
         ORDER BY horas_total DESC NULLS LAST
         LIMIT 200`,
        [p.de, p.ate, minVisitas]
    );
    res.json(r.rows);
}));

// Dispara o processamento de um período em segundo plano (histórico).
router.post('/processar', asyncHandler(async (req, res) => {
    const { de, ate } = req.body || {};
    if (!DATA.test(de || '') || !DATA.test(ate || '')) {
        return res.status(400).json({ erro: 'Informe de e ate no formato AAAA-MM-DD.' });
    }
    if (estado.rodando) return res.status(409).json({ erro: 'Já existe um processamento em andamento.', estado });
    executar(de, ate).catch((err) => console.error('Rastreio (processar) falhou:', err.message));
    res.status(202).json({ ok: true, mensagem: `Processando ${de} a ${ate} em segundo plano.` });
}));

// Diagnóstico: o que ficou de fora e por quê (por placa e por motivo), e
// quantos clientes estão com coordenada genérica ou não visitados longe.
router.get('/diagnostico', asyncHandler(async (req, res) => {
    const p = periodo(req, res, 120);
    if (!p) return;
    const porPlaca = await pool.query(
        `SELECT COALESCE(placa, '(sem placa)') AS placa,
                COUNT(*) AS cargas,
                COUNT(*) FILTER (WHERE situacao = 'ok') AS ok,
                COUNT(*) FILTER (WHERE situacao = 'sem_viagem') AS sem_viagem,
                COUNT(*) FILTER (WHERE situacao = 'sem_rastreador') AS sem_rastreador,
                COUNT(*) FILTER (WHERE situacao = 'sem_placa') AS sem_placa,
                COUNT(*) FILTER (WHERE placa_gps IS NOT NULL AND regexp_replace(upper(placa_gps), '[^A-Z0-9]', '', 'g')
                                 <> regexp_replace(upper(COALESCE(placa, '')), '[^A-Z0-9]', '', 'g')) AS feita_por_outro_caminhao,
                COUNT(*) FILTER (WHERE outras_placas IS NOT NULL) AS em_mais_de_um_caminhao,
                ROUND(AVG(clientes_total), 1) AS clientes_por_carga
         FROM rastreio_cargas WHERE data_entrega BETWEEN $1 AND $2
         GROUP BY 1 ORDER BY cargas DESC`,
        [p.de, p.ate]
    );
    const motivos = await pool.query(
        `SELECT observacao, COUNT(*) AS cargas
         FROM rastreio_cargas WHERE data_entrega BETWEEN $1 AND $2 AND situacao = 'sem_viagem'
         GROUP BY 1 ORDER BY 2 DESC`,
        [p.de, p.ate]
    );
    const visitas = await pool.query(
        `SELECT v.situacao, v.coordenada_generica,
                CASE WHEN v.situacao <> 'nao_visitado' THEN NULL
                     WHEN v.distancia_m < 1000 THEN 'até 1 km'
                     WHEN v.distancia_m < 5000 THEN '1 a 5 km'
                     WHEN v.distancia_m IS NULL THEN 'sem parada'
                     ELSE 'mais de 5 km' END AS distancia_parada_mais_perto,
                COUNT(*) AS clientes
         FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
         WHERE c.data_entrega BETWEEN $1 AND $2 AND c.situacao = 'ok'
         GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
        [p.de, p.ate]
    );
    // Cliente não visitado pelo caminhão da carga, mas com parada de OUTRO
    // caminhão a até ~300 m entre 1 dia antes e 3 depois: sinal de que a
    // placa da carga no WiBi não é o caminhão que fez a entrega.
    const outroCaminhao = await pool.query(
        `WITH nv AS (
            SELECT v.id, v.latitude, v.longitude, c.placa, c.data_entrega
            FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
            WHERE c.data_entrega BETWEEN $1 AND $2 AND v.situacao = 'nao_visitado' AND v.latitude IS NOT NULL
         ), achou AS (
            SELECT DISTINCT ON (nv.id) nv.id, nv.placa AS placa_wibi, p.placa AS placa_gps
            FROM nv JOIN rastreio_paradas p
              ON p.placa <> nv.placa AND p.tipo <> 'base'
             AND p.inicio_em >= (nv.data_entrega - 1)::timestamp AT TIME ZONE 'America/Fortaleza'
             AND p.inicio_em < (nv.data_entrega + 4)::timestamp AT TIME ZONE 'America/Fortaleza'
             AND p.latitude BETWEEN nv.latitude - 0.0027 AND nv.latitude + 0.0027
             AND p.longitude BETWEEN nv.longitude - 0.0027 AND nv.longitude + 0.0027
            ORDER BY nv.id, p.inicio_em
         )
         SELECT placa_wibi, placa_gps, COUNT(*) AS clientes
         FROM achou GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 25`,
        [p.de, p.ate]
    );
    const totalNaoVisitados = await pool.query(
        `SELECT COUNT(*) AS total FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
         WHERE c.data_entrega BETWEEN $1 AND $2 AND v.situacao = 'nao_visitado'`,
        [p.de, p.ate]
    );
    const origens = await pool.query(
        `SELECT v.coord_origem, v.situacao, COUNT(*) AS clientes
         FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
         WHERE c.data_entrega BETWEEN $1 AND $2 AND v.coord_origem IS NOT NULL
         GROUP BY 1, 2 ORDER BY 1, 2`,
        [p.de, p.ate]
    );
    const amostraLonge = await pool.query(
        `SELECT c.wibi_ca_id, to_char(c.data_entrega, 'DD/MM') AS data, c.placa, v.cliente_nome, v.cidade,
                v.latitude, v.longitude, v.coord_origem, ROUND(v.distancia_m / 1000.0, 1) AS km_da_parada_mais_perto
         FROM rastreio_visitas v JOIN rastreio_cargas c USING (wibi_ca_id)
         WHERE c.data_entrega BETWEEN $1 AND $2 AND v.situacao = 'nao_visitado' AND v.distancia_m > 5000
         ORDER BY random() LIMIT 15`,
        [p.de, p.ate]
    );
    res.json({
        de: p.de,
        ate: p.ate,
        porPlaca: porPlaca.rows,
        motivosSemViagem: motivos.rows,
        visitas: visitas.rows,
        naoVisitadosTotal: Number(totalNaoVisitados.rows[0].total),
        naoVisitadosComParadaDeOutroCaminhao: outroCaminhao.rows,
        coordenadasPorOrigem: origens.rows,
        amostraNaoVisitadosLonge: amostraLonge.rows
    });
}));

router.get('/status', asyncHandler(async (req, res) => {
    const resumo = await pool.query(
        `SELECT to_char(MIN(data_entrega), 'YYYY-MM-DD') AS primeira_data,
                to_char(MAX(data_entrega), 'YYYY-MM-DD') AS ultima_data,
                COUNT(*) AS cargas, MAX(processado_em) AS ultimo_processamento
         FROM rastreio_cargas`
    );
    res.json({ ...estado, banco: resumo.rows[0] });
}));

module.exports = router;
