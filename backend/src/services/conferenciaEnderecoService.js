const { pool } = require('../db/pg');
const { distanciaHaversineKm } = require('./routeOptimizer');

// Tolerância inicial pra considerar o GPS da chegada "bateu" com o cadastro.
// Ponto de partida razoável (300m, cobre erro normal de GPS/estacionamento
// na frente vs atrás do estabelecimento), mas é só isso -- não foi
// negociado com ninguém, ajustar se a prática mostrar que precisa de mais
// ou menos tolerância.
const TOLERANCIA_KM = 0.3;

/**
 * Registra/atualiza a conferência de endereço de um cliente a partir do
 * GPS capturado numa chegada real. Chamado pelo paradas.js sempre que uma
 * parada é marcada "chegada" com GPS capturado com sucesso.
 *
 * Não corrige nada sozinho no WiBi -- só grava o resultado (bateu ou não)
 * pra alguém revisar depois. Uma vez "conferido", fica conferido (não some
 * se uma entrega futura do mesmo cliente não tiver GPS capturado).
 */
async function registrarConferencia({ wibiClCodigo, clienteNome, enderecoCadastro, latitudeCadastro, longitudeCadastro, latitudeConferida, longitudeConferida, cargaId }) {
    if (!wibiClCodigo || latitudeCadastro == null || longitudeCadastro == null || latitudeConferida == null || longitudeConferida == null) {
        return null;
    }

    const distanciaKm = distanciaHaversineKm(latitudeCadastro, longitudeCadastro, latitudeConferida, longitudeConferida);
    const status = distanciaKm <= TOLERANCIA_KM ? 'conferido' : 'divergente';

    const result = await pool.query(
        `INSERT INTO conferencia_enderecos
            (wibi_cl_codigo, cliente_nome, endereco_cadastro, latitude_cadastro, longitude_cadastro,
             latitude_conferida, longitude_conferida, distancia_km, status, carga_id_conferencia, conferido_em, atualizado_em)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), now())
         ON CONFLICT (wibi_cl_codigo) DO UPDATE SET
            cliente_nome = EXCLUDED.cliente_nome,
            endereco_cadastro = EXCLUDED.endereco_cadastro,
            latitude_cadastro = EXCLUDED.latitude_cadastro,
            longitude_cadastro = EXCLUDED.longitude_cadastro,
            latitude_conferida = EXCLUDED.latitude_conferida,
            longitude_conferida = EXCLUDED.longitude_conferida,
            distancia_km = EXCLUDED.distancia_km,
            status = EXCLUDED.status,
            carga_id_conferencia = EXCLUDED.carga_id_conferencia,
            conferido_em = now(),
            atualizado_em = now()
         RETURNING *`,
        [wibiClCodigo, clienteNome, enderecoCadastro, latitudeCadastro, longitudeCadastro,
            latitudeConferida, longitudeConferida, distanciaKm.toFixed(3), status, cargaId]
    );
    return result.rows[0];
}

/**
 * Progresso da conferência pra uma carga específica: cada parada da carga,
 * cruzada com o registro de conferência do cliente (se já existir).
 * Mostra "X de Y já conferidos" e destaca quem deu divergente.
 */
async function progressoCarga(cargaId) {
    const paradas = await pool.query(
        `SELECT p.id, p.wibi_cl_codigo, p.cliente_nome, p.cliente_endereco, p.latitude, p.longitude
         FROM paradas p
         WHERE p.carga_id = $1
         ORDER BY p.sequencia`,
        [cargaId]
    );

    if (paradas.rows.length === 0) return null;

    const codigos = paradas.rows.map((p) => p.wibi_cl_codigo);
    const conferencias = await pool.query(
        `SELECT * FROM conferencia_enderecos WHERE wibi_cl_codigo = ANY($1)`,
        [codigos]
    );
    const porCodigo = new Map(conferencias.rows.map((c) => [c.wibi_cl_codigo, c]));

    const clientes = paradas.rows.map((p) => {
        const c = porCodigo.get(p.wibi_cl_codigo);
        return {
            wibiClCodigo: p.wibi_cl_codigo,
            clienteNome: p.cliente_nome,
            status: c ? c.status : 'pendente',
            distanciaKm: c ? Number(c.distancia_km) : null,
            conferidoEm: c ? c.conferido_em : null
        };
    });

    return {
        cargaId,
        totalClientes: clientes.length,
        conferidos: clientes.filter((c) => c.status === 'conferido').length,
        divergentes: clientes.filter((c) => c.status === 'divergente').length,
        pendentes: clientes.filter((c) => c.status === 'pendente').length,
        clientes
    };
}

module.exports = { registrarConferencia, progressoCarga, TOLERANCIA_KM };
