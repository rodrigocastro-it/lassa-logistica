/**
 * Integração com a API da Point Track (rastreamento GPS).
 * Ver manual "Integracao_pointTrack_V3.2.pdf" e testes reais feitos em
 * 2026-09-20 (histórico do projeto) para os formatos abaixo — nenhum campo
 * aqui foi inventado.
 *
 * Autenticação: PUT /Rest2/login.json (email/senha) -> JWT válido por 4h,
 * mais a lista `rastreados` (cada um com `id` = rastreado_id e
 * `veiculo.placa`). Guardamos token + mapa placa->rastreado_id em memória,
 * renovando antes de expirar.
 */
require('dotenv').config();

const BASE_URL = process.env.POINTTRACK_BASE_URL || 'https://sistema.pointtrack.com.br';
const EMAIL = process.env.POINTTRACK_EMAIL;
const SENHA = process.env.POINTTRACK_SENHA;

// Token dura 4h; renovamos com folga de 10 min.
const MARGEM_RENOVACAO_MS = 10 * 60 * 1000;
const DURACAO_TOKEN_MS = 4 * 60 * 60 * 1000;

let cache = {
    token: null,
    expiraEm: 0,
    placaParaRastreadoId: new Map(),
    rastreadoIdParaPlaca: new Map()
};

async function login() {
    if (!EMAIL || !SENHA) {
        throw new Error('POINTTRACK_EMAIL / POINTTRACK_SENHA não configurados.');
    }

    const res = await fetch(`${BASE_URL}/Rest2/login.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: EMAIL, senha: SENHA })
    });
    const data = await res.json();

    if (data.ret_code !== 200) {
        throw new Error(`Falha no login da Point Track: ${data.ret_msg}`);
    }

    // Duas ou mais entradas podem ter a mesma placa na Point Track (ex.: o
    // caminhão em si e um acessório/baú cadastrado à parte, sem rastreador
    // físico vinculado). Nesses casos, só o "rastreado" com tracker ativo
    // (vinculado_rastreador) deve ganhar — senão a gente pode acabar
    // consultando posição de um item sem GPS de verdade, travado numa
    // posição antiga.
    const placaParaRastreadoId = new Map();
    for (const item of data.rastreados || []) {
        const r = item.Rastreado;
        const placa = r?.veiculo?.placa;
        if (!placa) continue;

        const chave = placa.replace(/[^A-Z0-9]/gi, '').toUpperCase();
        const temRastreadorAtivo = r.vinculado_rastreador === '1' && !!r.rastreador_id;
        const existente = placaParaRastreadoId.get(chave);

        if (existente && !temRastreadorAtivo && existente.temRastreadorAtivo) {
            continue; // já tem uma entrada melhor (com rastreador) pra essa placa
        }
        if (existente) {
            console.warn(`Point Track: placa duplicada "${placa}" (rastreados ${existente.id} e ${r.id}).`);
        }
        placaParaRastreadoId.set(chave, { id: r.id, temRastreadorAtivo });
    }

    const rastreadoIdParaPlaca = new Map();
    for (const [chave, v] of placaParaRastreadoId) rastreadoIdParaPlaca.set(String(v.id), chave);

    cache = {
        token: data.token,
        expiraEm: Date.now() + DURACAO_TOKEN_MS,
        placaParaRastreadoId,
        rastreadoIdParaPlaca
    };
}

async function garantirLogin() {
    if (!cache.token || Date.now() > cache.expiraEm - MARGEM_RENOVACAO_MS) {
        await login();
    }
}

// Placa no padrão Mercosul: o 5º caractere (dígito) vira letra (0=A ...
// 9=J). Um sistema pode ter a placa antiga e o outro a nova (ex.: WiBi
// OIN8322, Point Track OIN8D22) -- tenta as duas formas.
function variacoesMercosul(chave) {
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(chave)) return [];
    const c = chave[4];
    const troca = /[0-9]/.test(c)
        ? String.fromCharCode(65 + Number(c))
        : (c >= 'A' && c <= 'J' ? String(c.charCodeAt(0) - 65) : null);
    return troca ? [chave.slice(0, 4) + troca + chave.slice(5)] : [];
}

function rastreadoIdPorPlaca(placa) {
    if (!placa) return null;
    const chave = placa.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    for (const k of [chave, ...variacoesMercosul(chave)]) {
        const entrada = cache.placaParaRastreadoId.get(k);
        if (entrada) return entrada.id;
    }
    return null;
}

/**
 * Último posicionamento de um veículo, identificado pela placa (como
 * cadastrada no WiBi em t_patrimonio.pm_placa).
 * Retorna null se a placa não estiver cadastrada na Point Track.
 */
async function obterPosicaoPorPlaca(placa) {
    await garantirLogin();

    const rastreadoId = rastreadoIdPorPlaca(placa);
    if (!rastreadoId) return null;

    const res = await fetch(`${BASE_URL}/RestPosicionamento/getPosicionamentos.json`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cache.token}`
        },
        body: JSON.stringify({ rastreado_id: rastreadoId })
    });
    const data = await res.json();

    if (data.ret_code !== 200) {
        throw new Error(`Falha ao consultar posicionamento: ${data.ret_msg}`);
    }

    const posicao = data.ultimoPosicionamento?.[0]?.UltimosPosicionamento
        || data.ultimoPosicionamento?.[0];
    if (!posicao) return null;

    return {
        latitude: parseFloat(posicao.latitude),
        longitude: parseFloat(posicao.longitude),
        velocidadeKmh: posicao.velocidade != null ? parseFloat(posicao.velocidade) : null,
        ignicaoLigada: !!posicao.ignicao,
        direcaoGraus: posicao.direcao != null ? parseFloat(posicao.direcao) : null,
        motorista: nomeMotorista(posicao.motorista),
        atualizadoEm: posicao.transmissao_datahora || null
    };
}

/**
 * Todas as posições de um veículo num dia (YYYY-MM-DD), como a API
 * devolve -- lista crua, quem usa normaliza (ver rastreioAlgoritmo).
 * Confirmado rodando a API real em 2026-12-23: PUT com rastreado_id +
 * data_pesquisa devolve `posicionamentos` com o dia inteiro (~1.750
 * posições, uma a cada ~50 s), e o histórico vai pelo menos até setembro.
 * Retorna null se a placa não estiver cadastrada na Point Track.
 */
async function obterPosicoesDoDia(placa, data) {
    await garantirLogin();

    const rastreadoId = rastreadoIdPorPlaca(placa);
    if (!rastreadoId) return null;

    const res = await fetch(`${BASE_URL}/RestPosicionamento/getPosicionamentos.json`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cache.token}`
        },
        body: JSON.stringify({ rastreado_id: rastreadoId, data_pesquisa: data })
    });
    const dados = await res.json();

    if (dados.ret_code !== 200) {
        throw new Error(`Falha ao consultar posições do dia ${data} (${placa}): ${dados.ret_msg}`);
    }
    return dados.posicionamentos || [];
}

// A Point Track pode mandar o motorista como texto ou como objeto (quando a
// identificação de motorista está ligada no rastreador).
function nomeMotorista(m) {
    if (!m) return null;
    if (typeof m === 'string') return m.trim() || null;
    const nome = m.nome || m.Motorista?.nome || m.name;
    return typeof nome === 'string' && nome.trim() ? nome.trim() : null;
}

/**
 * Última posição de todos os veículos numa consulta só (GET do manual:
 * "retorna o último posicionamento de cada veículo da empresa"). Chave é a
 * placa como está na Point Track, sem traço.
 */
async function obterPosicoesFrota() {
    await garantirLogin();
    const res = await fetch(`${BASE_URL}/RestPosicionamento/getPosicionamentos.json`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cache.token}` }
    });
    const data = await res.json();
    if (data.ret_code !== 200) throw new Error(`Falha ao consultar a frota: ${data.ret_msg}`);
    const saida = [];
    for (const item of data.ultimoPosicionamento || []) {
        const p = item?.UltimosPosicionamento || item?.Posicionamento || item;
        const placa = cache.rastreadoIdParaPlaca.get(String(p?.rastreado_id));
        if (!placa) continue;
        const lat = parseFloat(p.latitude);
        const lng = parseFloat(p.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        saida.push({
            placa,
            latitude: lat,
            longitude: lng,
            velocidadeKmh: p.velocidade != null ? parseFloat(p.velocidade) : null,
            ignicaoLigada: p.ignicao === true || p.ignicao === '1' || p.ignicao === 1,
            motorista: nomeMotorista(p.motorista),
            atualizadoEm: p.transmissao_datahora || null
        });
    }
    return saida;
}

module.exports = { obterPosicaoPorPlaca, obterPosicoesDoDia, obterPosicoesFrota, variacoesMercosul };
