const { getWibiPool, sql } = require('../db/wibi');

/**
 * Busca uma carga no WiBi pelo número (t_carga.ca_id) e monta a lista de
 * paradas (clientes) com endereço/GPS/telefone, além do veículo.
 *
 * Cadeia de tabelas confirmada manualmente em 2026-09-20 (ver histórico do
 * projeto): t_carga -> t_carga_vendas -> t_vendas -> t_clientes ->
 * t_entidades / t_enderecos, e t_carga -> t_veiculos -> t_patrimonio (placa).
 *
 * Só leitura — este sistema nunca grava no banco do WiBi.
 */
async function getCargaByNumero(caId) {
    const pool = await getWibiPool();

    const cargaResult = await pool.request()
        .input('caId', sql.Int, caId)
        .query(`
            SELECT ca.ca_id, ca.ca_status, ca.ca_data_entrega, ca.ca_data_final,
                   ca.ca_km_prevista, ca.ca_peso, ca.ve_codigo,
                   pm.pm_placa, pm.pm_descricao, pm.pm_marca, pm.pm_modelo
            FROM dbo.t_carga ca
            LEFT JOIN dbo.t_veiculos v ON v.ve_codigo = ca.ve_codigo
            LEFT JOIN dbo.t_patrimonio pm ON pm.pm_codigo = v.pm_codigo
            WHERE ca.ca_id = @caId
        `);

    if (cargaResult.recordset.length === 0) {
        return null;
    }
    const carga = cargaResult.recordset[0];

    const paradasResult = await pool.request()
        .input('caId', sql.Int, caId)
        .query(`
            SELECT cv.vd_codigo, v.cl_codigo, v.vd_status, v.vd_data_entrega,
                   cl.en_codigo, cl.cl_latitude, cl.cl_longitude,
                   cl.cl_h_inicial_entrega, cl.cl_h_final_entrega,
                   en.en_nome_completo, en.en_nome_abreviado,
                   en.en_fone_1, en.en_fone_2, en.en_fone_3,
                   ed.ed_endereco_completo, ed.ed_logradouro, ed.ed_numero,
                   ed.ed_complemento, ed.ed_ponto_ref, ed.ed_cep,
                   ed.ed_latitude, ed.ed_longitude, ed.ed_error
            FROM dbo.t_carga_vendas cv
            JOIN dbo.t_vendas v ON v.vd_codigo = cv.vd_codigo
            LEFT JOIN dbo.t_clientes cl ON cl.cl_codigo = v.cl_codigo
            LEFT JOIN dbo.t_entidades en ON en.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_enderecos ed ON ed.en_codigo = cl.en_codigo
            WHERE cv.ca_id = @caId
            ORDER BY cv.vd_codigo
        `);

    const paradas = paradasResult.recordset.map((row) => {
        // Prioriza o GPS geocodado de t_enderecos; cai para t_clientes se faltar.
        const latitude = parseFloat(row.ed_latitude ?? row.cl_latitude) || null;
        const longitude = parseFloat(row.ed_longitude ?? row.cl_longitude) || null;

        return {
            vdCodigo: row.vd_codigo,
            clCodigo: row.cl_codigo,
            vdStatus: row.vd_status,
            clienteNome: row.en_nome_abreviado || row.en_nome_completo || null,
            telefone: row.en_fone_1 || row.en_fone_2 || row.en_fone_3 || null,
            endereco: row.ed_endereco_completo
                || [row.ed_logradouro, row.ed_numero, row.ed_complemento].filter(Boolean).join(', ') || null,
            pontoReferencia: row.ed_ponto_ref || null,
            cep: row.ed_cep || null,
            latitude,
            longitude,
            gpsComErro: !!row.ed_error,
            janelaEntrega: {
                inicio: row.cl_h_inicial_entrega || null,
                fim: row.cl_h_final_entrega || null
            }
        };
    });

    return {
        caId: carga.ca_id,
        status: carga.ca_status,
        dataEntrega: carga.ca_data_entrega,
        dataFinal: carga.ca_data_final,
        kmPrevista: carga.ca_km_prevista,
        peso: carga.ca_peso,
        veiculo: carga.pm_placa
            ? {
                placa: carga.pm_placa,
                descricao: carga.pm_descricao,
                marca: carga.pm_marca,
                modelo: carga.pm_modelo
            }
            : null,
        paradas
    };
}

/**
 * Lista as cargas "em aberto" no WiBi até uma data (ca_status = 'A' e
 * ca_data_entrega <= data). Confirmado com a Nina (torre de controle) em
 * 2026-10-09: status 'A' = aberta/ainda não despachada, 'P' = em rota
 * sendo entregue, 'F' = finalizada. Carga aberta pode ficar de um dia
 * anterior (ex: faltou mercadoria) — por isso o filtro é "<=" e não "=".
 *
 * Só leitura — não cria nada local, é só pra listar o que existe no WiBi.
 */
async function listarCargasAbertas(dataLimite) {
    const pool = await getWibiPool();

    const result = await pool.request()
        .input('dataLimite', sql.Date, dataLimite)
        .query(`
            SELECT ca.ca_id, ca.ca_data_entrega, ca.ca_peso, ca.ve_codigo,
                   pm.pm_placa, pm.pm_descricao,
                   (SELECT COUNT(*) FROM dbo.t_carga_vendas cv WHERE cv.ca_id = ca.ca_id) AS total_notas
            FROM dbo.t_carga ca
            LEFT JOIN dbo.t_veiculos v ON v.ve_codigo = ca.ve_codigo
            LEFT JOIN dbo.t_patrimonio pm ON pm.pm_codigo = v.pm_codigo
            WHERE ca.ca_status = 'A' AND ca.ca_data_entrega <= @dataLimite
            ORDER BY ca.ca_data_entrega, ca.ca_id
        `);

    return result.recordset.map((row) => ({
        caId: row.ca_id,
        dataEntrega: row.ca_data_entrega,
        peso: row.ca_peso,
        totalNotas: row.total_notas,
        veiculo: row.pm_placa
            ? { placa: row.pm_placa, descricao: row.pm_descricao }
            : null
    }));
}

/**
 * Lista as cargas "em entrega" no WiBi (ca_status = 'P', confirmado com a
 * Nina em 2026-10-09 como "saiu, tá entregando"), com data de entrega até
 * a data informada. Independe de a carga ter sido carregada ou não no
 * nosso sistema -- é pra Nina ver o que tá rodando na rua sem precisar
 * pedir pra Jacineuda ou abrir o WiBi.
 *
 * Só leitura -- não cria nada local.
 */
async function listarCargasEmEntrega(dataLimite) {
    const pool = await getWibiPool();

    const result = await pool.request()
        .input('dataLimite', sql.Date, dataLimite)
        .query(`
            SELECT ca.ca_id, ca.ca_data_entrega, ca.ca_peso, ca.ve_codigo,
                   pm.pm_placa, pm.pm_descricao,
                   (SELECT COUNT(*) FROM dbo.t_carga_vendas cv WHERE cv.ca_id = ca.ca_id) AS total_notas
            FROM dbo.t_carga ca
            LEFT JOIN dbo.t_veiculos v ON v.ve_codigo = ca.ve_codigo
            LEFT JOIN dbo.t_patrimonio pm ON pm.pm_codigo = v.pm_codigo
            WHERE ca.ca_status = 'P' AND ca.ca_data_entrega <= @dataLimite
            ORDER BY ca.ca_data_entrega, ca.ca_id
        `);

    return result.recordset.map((row) => ({
        caId: row.ca_id,
        dataEntrega: row.ca_data_entrega,
        peso: row.ca_peso,
        totalNotas: row.total_notas,
        veiculo: row.pm_placa
            ? { placa: row.pm_placa, descricao: row.pm_descricao }
            : null
    }));
}

/**
 * Busca uma carga no WiBi pelo número e agrupa os clientes por cidade, com
 * o valor total de cada venda e a cidade (confirmado em 2026-10-17):
 *   - valor da venda: t_vendas.vd_valortotal
 *   - cidade do cliente: t_enderecos.cd_id -> t_cidades.cd_descricao
 *
 * Usada pra avaliar se o total de cada cidade dentro da carga compensa o
 * deslocamento (ver custoLogisticoService). Só leitura.
 *
 * Dois ajustes feitos em 2026-11-27, depois de ver como o projeto irmão
 * (lassa-painel-comercial-bd, `lib/memoria/viabilidadeCarga.js`) já lida
 * com o mesmo problema -- evita reinventar/adivinhar algo que já tinha
 * confirmação real lá:
 * 1. `vd_status = 12` é venda CANCELADA (confirmado nesse código irmão) --
 *    excluída daqui, senão o valor total da carga ficava inflado com venda
 *    que nem vai sair de verdade.
 * 2. `t_carga.ro_id -> t_roteiro.ro_descricao` é o nome da rota que o
 *    próprio WiBi já classifica pra essa carga -- mais confiável do que
 *    tentar adivinhar a rota só pelo nome da cidade (ver
 *    `rotasConhecidasService.identificarRotaPorNome`). Devolvido aqui como
 *    `roteiroNome`; ainda não trocamos o identificarRotaPorNome por ele
 *    (ele cobre caso a caso por cidade, útil pro corte "desvio" dentro da
 *    mesma rota), mas dá pra cruzar os dois.
 */
async function getCargaParaAvaliacao(caId) {
    const pool = await getWibiPool();

    const cargaResult = await pool.request()
        .input('caId', sql.Int, caId)
        .query(`
            SELECT ca.ca_id, ca.ca_status, ca.ca_data_entrega, ca.ro_id, r.ro_descricao
            FROM dbo.t_carga ca
            LEFT JOIN dbo.t_roteiro r ON r.ro_id = ca.ro_id
            WHERE ca.ca_id = @caId
        `);

    if (cargaResult.recordset.length === 0) {
        return null;
    }
    const carga = cargaResult.recordset[0];

    const vendasResult = await pool.request()
        .input('caId', sql.Int, caId)
        .query(`
            SELECT cv.vd_codigo, v.cl_codigo, v.vd_valortotal, v.vd_status,
                   cl.en_codigo, cl.cl_latitude, cl.cl_longitude,
                   en.en_nome_completo, en.en_nome_abreviado,
                   ed.ed_latitude, ed.ed_longitude, ed.ed_error,
                   ed.ed_endereco_completo, ed.cd_id,
                   cid.cd_descricao, cid.uf_id
            FROM dbo.t_carga_vendas cv
            JOIN dbo.t_vendas v ON v.vd_codigo = cv.vd_codigo
            LEFT JOIN dbo.t_clientes cl ON cl.cl_codigo = v.cl_codigo
            LEFT JOIN dbo.t_entidades en ON en.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_enderecos ed ON ed.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_cidades cid ON cid.cd_id = ed.cd_id
            WHERE cv.ca_id = @caId AND v.vd_status <> 12
            ORDER BY cid.cd_descricao, cv.vd_codigo
        `);

    const vendas = vendasResult.recordset.map((row) => ({
        vdCodigo: row.vd_codigo,
        clCodigo: row.cl_codigo,
        valorTotal: Number(row.vd_valortotal) || 0,
        clienteNome: row.en_nome_abreviado || row.en_nome_completo || null,
        endereco: row.ed_endereco_completo || null,
        cidadeId: row.cd_id ?? null,
        cidadeNome: row.cd_descricao || 'Sem cidade cadastrada',
        uf: row.uf_id || null,
        latitude: parseFloat(row.ed_latitude ?? row.cl_latitude) || null,
        longitude: parseFloat(row.ed_longitude ?? row.cl_longitude) || null,
        gpsComErro: !!row.ed_error
    }));

    return {
        caId: carga.ca_id,
        status: carga.ca_status,
        dataEntrega: carga.ca_data_entrega,
        roteiroId: carga.ro_id ?? null,
        roteiroNome: (carga.ro_descricao || '').trim() || null,
        vendas
    };
}

/**
 * Vendas já lançadas no WiBi que ainda não foram colocadas em NENHUMA
 * carga (não existem em t_carga_vendas) -- a base pra montar um
 * itinerário do zero sem precisar que alguém já tenha aberto uma carga
 * com aquele número (pedido do Rodrigo em 2026-11-27: "faz aí o
 * itinerário da rota X" sem ele precisar olhar o WiBi primeiro).
 *
 * `v.vd_status <> 12` exclui venda cancelada -- confirmado pelo mesmo
 * código do projeto irmão citado acima. Não conhecemos o significado dos
 * outros valores de vd_status ainda, então nenhum outro filtro de status
 * é aplicado aqui; cada venda retornada traz o `vdStatus` bruto pra quem
 * usar poder decidir/filtrar melhor depois, sem a gente adivinhar.
 */
async function listarVendasSemCarga({ dataInicio, dataFim }) {
    const pool = await getWibiPool();

    const result = await pool.request()
        .input('dataInicio', sql.Date, dataInicio)
        .input('dataFim', sql.Date, dataFim)
        .query(`
            SELECT v.vd_codigo, v.cl_codigo, v.vd_valortotal, v.vd_status, v.vd_data_entrega,
                   cl.en_codigo, cl.cl_latitude, cl.cl_longitude,
                   en.en_nome_completo, en.en_nome_abreviado,
                   ed.ed_latitude, ed.ed_longitude, ed.ed_error,
                   ed.ed_endereco_completo, ed.cd_id,
                   cid.cd_descricao, cid.uf_id
            FROM dbo.t_vendas v
            LEFT JOIN dbo.t_clientes cl ON cl.cl_codigo = v.cl_codigo
            LEFT JOIN dbo.t_entidades en ON en.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_enderecos ed ON ed.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_cidades cid ON cid.cd_id = ed.cd_id
            WHERE v.vd_data_entrega BETWEEN @dataInicio AND @dataFim
              AND v.vd_status <> 12
              AND NOT EXISTS (SELECT 1 FROM dbo.t_carga_vendas cv WHERE cv.vd_codigo = v.vd_codigo)
            ORDER BY cid.cd_descricao, v.vd_codigo
        `);

    return result.recordset.map((row) => ({
        vdCodigo: row.vd_codigo,
        vdStatus: row.vd_status,
        clCodigo: row.cl_codigo,
        valorTotal: Number(row.vd_valortotal) || 0,
        clienteNome: row.en_nome_abreviado || row.en_nome_completo || null,
        endereco: row.ed_endereco_completo || null,
        cidadeId: row.cd_id ?? null,
        cidadeNome: row.cd_descricao || 'Sem cidade cadastrada',
        uf: row.uf_id || null,
        latitude: parseFloat(row.ed_latitude ?? row.cl_latitude) || null,
        longitude: parseFloat(row.ed_longitude ?? row.cl_longitude) || null,
        gpsComErro: !!row.ed_error
    }));
}

/**
 * Todas as cargas despachadas (ca_status 'P' em rota ou 'F' finalizada,
 * confirmado com a Nina em 2026-10-09) com data de entrega no período,
 * já com as vendas, clientes, cidade e coordenadas -- uma consulta só,
 * pra o rastreio automático pelo GPS (rastreioService) não precisar fazer
 * uma consulta por carga ao reprocessar meses de histórico.
 *
 * Mesma cadeia de tabelas de getCargaByNumero/getCargaParaAvaliacao.
 * Venda cancelada (vd_status 12) vem marcada, não excluída: o caminhão
 * pode ter passado no cliente mesmo assim (cancelamento é lançado quando
 * o motorista volta). Só leitura.
 */
async function listarCargasDespachadasPorPeriodo(de, ate) {
    const pool = await getWibiPool();

    const result = await pool.request()
        .input('de', sql.Date, de)
        .input('ate', sql.Date, ate)
        .query(`
            SELECT ca.ca_id, ca.ca_status, ca.ca_data_entrega, pm.pm_placa,
                   r.ro_descricao,
                   cv.vd_codigo, v.cl_codigo, v.vd_status, v.vd_valortotal,
                   en.en_nome_completo, en.en_nome_abreviado,
                   cl.cl_latitude, cl.cl_longitude,
                   ed.ed_latitude, ed.ed_longitude, ed.ed_error,
                   cid.cd_descricao
            FROM dbo.t_carga ca
            LEFT JOIN dbo.t_veiculos ve ON ve.ve_codigo = ca.ve_codigo
            LEFT JOIN dbo.t_patrimonio pm ON pm.pm_codigo = ve.pm_codigo
            LEFT JOIN dbo.t_roteiro r ON r.ro_id = ca.ro_id
            JOIN dbo.t_carga_vendas cv ON cv.ca_id = ca.ca_id
            JOIN dbo.t_vendas v ON v.vd_codigo = cv.vd_codigo
            LEFT JOIN dbo.t_clientes cl ON cl.cl_codigo = v.cl_codigo
            LEFT JOIN dbo.t_entidades en ON en.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_enderecos ed ON ed.en_codigo = cl.en_codigo
            LEFT JOIN dbo.t_cidades cid ON cid.cd_id = ed.cd_id
            WHERE ca.ca_status IN ('P', 'F')
              AND ca.ca_data_entrega >= @de AND ca.ca_data_entrega <= @ate
            ORDER BY ca.ca_id, cv.vd_codigo
        `);

    const cargas = new Map();
    for (const row of result.recordset) {
        if (!cargas.has(row.ca_id)) {
            cargas.set(row.ca_id, {
                caId: row.ca_id,
                status: row.ca_status,
                dataEntrega: row.ca_data_entrega instanceof Date
                    ? row.ca_data_entrega.toISOString().slice(0, 10)
                    : String(row.ca_data_entrega).slice(0, 10),
                placa: row.pm_placa || null,
                roteiroNome: (row.ro_descricao || '').trim() || null,
                vendas: []
            });
        }
        const carga = cargas.get(row.ca_id);
        // t_enderecos pode ter mais de uma linha por entidade: a mesma
        // venda viria repetida. Fica a primeira, e as coordenadas das
        // outras linhas entram como candidatas.
        // Coordenadas candidatas: a do endereço geocodado (descartada se o
        // próprio WiBi marcou erro de geocodificação em ed_error) e a do
        // cadastro do cliente.
        const candidatas = [];
        const edLat = parseFloat(row.ed_latitude) || null;
        const edLng = parseFloat(row.ed_longitude) || null;
        if (edLat != null && edLng != null && !row.ed_error) candidatas.push({ lat: edLat, lng: edLng, origem: 'endereco' });
        const clLat = parseFloat(row.cl_latitude) || null;
        const clLng = parseFloat(row.cl_longitude) || null;
        if (clLat != null && clLng != null) candidatas.push({ lat: clLat, lng: clLng, origem: 'cliente' });
        const existente = carga.vendas.find((v) => v.vdCodigo === row.vd_codigo);
        if (existente) {
            existente.coordenadas.push(...candidatas);
            continue;
        }
        carga.vendas.push({
            vdCodigo: row.vd_codigo,
            clCodigo: row.cl_codigo,
            clienteNome: row.en_nome_abreviado || row.en_nome_completo || null,
            cidade: row.cd_descricao || null,
            valorTotal: Number(row.vd_valortotal) || 0,
            cancelada: row.vd_status === 12,
            coordenadas: candidatas
        });
    }
    return [...cargas.values()];
}

module.exports = {
    listarCargasDespachadasPorPeriodo,
    getCargaByNumero,
    listarCargasAbertas,
    listarCargasEmEntrega,
    getCargaParaAvaliacao,
    listarVendasSemCarga
};
