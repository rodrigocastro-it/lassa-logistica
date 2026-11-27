/**
 * Cliente HTTP pro backend do lassa-painel-comercial-bd (outro projeto,
 * mesma empresa) -- consome a análise de viabilidade de carga de lá
 * (`lib/memoria/viabilidadeCarga.js`, GET /api/memoria/cargas/viabilidade)
 * em vez de reimplementar a mesma lógica aqui. Decisão confirmada com o
 * Rodrigo em 2026-11-27: aquele projeto já compara cargas parecidas por
 * CLIENTE em comum (mais preciso que por cidade), usa a rota oficial do
 * WiBi (t_roteiro) e já cruza com os fatos extraídos do WhatsApp
 * (mínimo por cidade, problema recorrente).
 *
 * Configuração em backend/.env (ver .env.example):
 *   MEMORIA_API_URL=http://host.docker.internal:8787/api/memoria
 *   MEMORIA_API_TOKEN=<o mesmo valor do MEMORIA_API_TOKEN de lá>
 *
 * Nunca derruba quem chamar: se a URL não estiver configurada, ou o outro
 * serviço estiver fora do ar, devolve null (quem usa decide se mostra um
 * aviso ou simplesmente omite essa seção) -- a avaliação por distância e
 * mínimo cadastrado (`custoLogisticoService`) sempre funciona sozinha,
 * com ou sem a memória disponível.
 */
async function chamarMemoria(caminho) {
    const base = process.env.MEMORIA_API_URL;
    if (!base) return null;

    const url = `${base.replace(/\/$/, '')}${caminho}`;
    const headers = {};
    if (process.env.MEMORIA_API_TOKEN) {
        headers['x-memoria-token'] = process.env.MEMORIA_API_TOKEN;
    }

    try {
        const controle = new AbortController();
        const timeout = setTimeout(() => controle.abort(), 8000);
        const resposta = await fetch(url, { headers, signal: controle.signal });
        clearTimeout(timeout);
        if (!resposta.ok) {
            console.error(`Memória (${caminho}) respondeu ${resposta.status}`);
            return null;
        }
        return await resposta.json();
    } catch (err) {
        console.error(`Falha ao consultar a memória (${caminho}):`, err.message);
        return null;
    }
}

/**
 * Viabilidade de uma carga específica (carga já montada no WiBi), com
 * comparação por cliente contra cargas parecidas e fatos da memória por
 * cidade. Ver `lib/memoria/viabilidadeCarga.js` no outro projeto pro
 * formato completo da resposta (clientes, cidades, cargasParecidas).
 */
async function buscarViabilidadeCarga(caId, { anteriores } = {}) {
    const params = new URLSearchParams({ carga: String(caId) });
    if (anteriores) params.set('anteriores', String(anteriores));
    return chamarMemoria(`/cargas/viabilidade?${params.toString()}`);
}

/**
 * Fatos da memória do WhatsApp por categoria/cidade (ex: mínimo
 * combinado, problema recorrente). Texto livre (`fato`) -- não tenta
 * extrair número nenhum automaticamente, é pra mostrar como conferência
 * humana ao lado do mínimo já cadastrado em `rotas_paradas_minimas`.
 */
async function buscarFatos({ categoria, cidade } = {}) {
    const params = new URLSearchParams();
    if (categoria) params.set('categoria', categoria);
    if (cidade) params.set('cidade', cidade);
    const query = params.toString() ? `?${params.toString()}` : '';
    return chamarMemoria(`/fatos${query}`);
}

module.exports = { buscarViabilidadeCarga, buscarFatos };
