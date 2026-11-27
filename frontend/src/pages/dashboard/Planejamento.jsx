import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import LogoLassa from '../../components/LogoLassa';

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const COR_SINAL = {
    atencao: 'bg-lassa-vermelho/10 text-lassa-vermelho',
    novo: 'bg-yellow-100 text-yellow-800',
    acima: 'bg-lassa-leve/20 text-lassa-profundo',
    habitual: 'bg-green-100 text-green-800'
};

function formatarReais(v) {
    return v != null ? `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '—';
}

// Várias cidades de uma mesma rota repetem exatamente o mesmo fato da
// memória (ex: a descrição inteira da rota Leste aparece em toda cidade
// dela) -- em vez de repetir o texto um monte de vezes, mostra cada fato
// uma vez só, com a lista de cidades que ele cobre.
function agruparFatosMemoria(cidades) {
    const porFato = new Map();
    for (const c of cidades) {
        for (const f of c.memoria || []) {
            if (!porFato.has(f.fato)) porFato.set(f.fato, new Set());
            porFato.get(f.fato).add(c.cidade);
        }
    }
    return [...porFato.entries()].map(([fato, cidadesSet]) => ({ fato, cidades: [...cidadesSet] }));
}

export default function Planejamento() {
    const [numeroCarga, setNumeroCarga] = useState('');
    const [carregando, setCarregando] = useState(false);
    const [erro, setErro] = useState('');
    const [resultado, setResultado] = useState(null); // { tipo: 'viabilidade' | 'simples', dados }
    const [mostrarHabituais, setMostrarHabituais] = useState(false);

    const [rotasConhecidas, setRotasConhecidas] = useState([]);
    const [rotaEscolhidaId, setRotaEscolhidaId] = useState('');
    const [resultadoRota, setResultadoRota] = useState(null);
    const [carregandoRota, setCarregandoRota] = useState(false);
    const [erroRota, setErroRota] = useState('');

    const [configAberta, setConfigAberta] = useState(false);
    const [config, setConfig] = useState(null);
    const [salvandoConfig, setSalvandoConfig] = useState(false);
    const [regioes, setRegioes] = useState([]);
    const [nomeRegiao, setNomeRegiao] = useState('');
    const [diaRegiao, setDiaRegiao] = useState('1');
    const [distanciaKm, setDistanciaKm] = useState('');
    const [resultadoMinimo, setResultadoMinimo] = useState(null);
    const [valorTotalCarga, setValorTotalCarga] = useState('');

    useEffect(() => {
        api.listarRotasConhecidas().then(setRotasConhecidas).catch(() => {});
    }, []);

    useEffect(() => {
        if (!configAberta || config) return;
        api.obterConfigCusto().then(setConfig);
        api.listarRegioes().then(setRegioes);
    }, [configAberta, config]);

    // Um botão só: tenta a viabilidade completa (clientes + memória); se o
    // painel comercial estiver fora do ar ou não configurado, cai sozinho
    // pro cálculo simples por cidade, sem assustar quem está usando.
    async function avaliar(e) {
        e.preventDefault();
        setErro('');
        setCarregando(true);
        setResultado(null);
        setMostrarHabituais(false);
        const caId = parseInt(numeroCarga, 10);
        try {
            const viabilidade = await api.viabilidadeCarga(caId);
            setResultado({ tipo: 'viabilidade', dados: viabilidade });
        } catch {
            try {
                const simples = await api.avaliarCarga(caId);
                setResultado({ tipo: 'simples', dados: simples });
            } catch (err) {
                setErro(err.message);
            }
        } finally {
            setCarregando(false);
        }
    }

    async function avaliarRotaAutomatico(e) {
        e.preventDefault();
        if (!rotaEscolhidaId) return;
        setErroRota('');
        setCarregandoRota(true);
        setResultadoRota(null);
        try {
            const r = await api.avaliarRotaAutomatico(rotaEscolhidaId);
            setResultadoRota(r);
        } catch (err) {
            setErroRota(err.message);
        } finally {
            setCarregandoRota(false);
        }
    }

    async function salvarConfig(e) {
        e.preventDefault();
        setSalvandoConfig(true);
        try {
            setConfig(await api.atualizarConfigCusto({
                custoKmCaminhao: config.custo_km_caminhao,
                fatorIdaVolta: config.fator_ida_volta,
                margemMultiplicador: config.margem_multiplicador
            }));
        } finally {
            setSalvandoConfig(false);
        }
    }

    async function calcular(e) {
        e.preventDefault();
        setResultadoMinimo(await api.calcularMinimo({ distanciaKm: parseFloat(distanciaKm) }));
    }

    async function adicionarRegiao(e) {
        e.preventDefault();
        if (!nomeRegiao) return;
        await api.criarRegiao(nomeRegiao, parseInt(diaRegiao, 10));
        setNomeRegiao('');
        setRegioes(await api.listarRegioes());
    }

    async function removerRegiao(id) {
        await api.removerRegiao(id);
        setRegioes(await api.listarRegioes());
    }

    const valorNumerico = parseFloat(valorTotalCarga);
    const diferencaManual = resultadoMinimo && !isNaN(valorNumerico) ? valorNumerico - resultadoMinimo.minimo : null;

    return (
        <div className="min-h-screen bg-lassa-branco">
            <header className="bg-white border-b sticky top-0 z-10">
                <div className="max-w-3xl mx-auto px-6 py-4 flex items-center gap-3">
                    <LogoLassa className="h-9" />
                    <span className="text-gray-300">|</span>
                    <h1 className="text-lg font-semibold text-gray-700">Planejamento de Carga</h1>
                    <Link to="/dashboard" className="ml-auto text-sm text-lassa-azul">← Acompanhamento de entregas</Link>
                </div>
            </header>

            <main className="max-w-3xl mx-auto px-6 py-6 space-y-5">
                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
                    <div>
                        <p className="font-semibold text-gray-700 text-lg">Vale a pena mandar essa carga?</p>
                        <p className="text-sm text-gray-400">Digita o número da carga lançada no WiBi.</p>
                    </div>
                    <form onSubmit={avaliar} className="flex flex-wrap items-end gap-3">
                        <input
                            className="border border-gray-200 rounded-lg px-3 py-2 w-48 text-lg focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                            value={numeroCarga}
                            onChange={(e) => setNumeroCarga(e.target.value)}
                            inputMode="numeric"
                            placeholder="ex: 28339"
                            autoFocus
                        />
                        <button
                            type="submit"
                            disabled={!numeroCarga || carregando}
                            className="bg-lassa-azul hover:bg-lassa-profundo transition-colors text-white rounded-lg px-6 py-2 text-lg font-medium disabled:opacity-50"
                        >
                            {carregando ? 'Avaliando...' : 'Avaliar'}
                        </button>
                    </form>

                    {erro && <p className="text-lassa-vermelho text-sm">{erro}</p>}

                    {resultado?.tipo === 'viabilidade' && (() => {
                        const v = resultado.dados;
                        const destaque = v.clientes.filter((c) => c.sinal !== 'habitual');
                        const habituais = v.clientes.filter((c) => c.sinal === 'habitual');
                        const fatos = agruparFatosMemoria(v.cidades);
                        return (
                            <div className="border-t pt-4 space-y-3">
                                <p className="text-sm text-gray-600">
                                    Carga #{v.carga.numero} — {v.carga.roteiro || 'sem roteiro'}
                                    {' · '}{v.resumo.clientes} cliente(s) · <strong>{formatarReais(v.resumo.valor)}</strong>
                                    {v.resumo.mediaValorParecidas != null && <> (média de sempre: {formatarReais(v.resumo.mediaValorParecidas)})</>}
                                </p>

                                {destaque.length > 0 && (
                                    <div className="divide-y">
                                        {destaque.map((c) => (
                                            <div key={c.codigoCliente} className="py-2 flex items-start justify-between gap-3 flex-wrap">
                                                <div>
                                                    <p className="font-medium text-gray-800 text-sm">
                                                        {c.cliente} <span className="text-gray-400 font-normal">— {c.cidade}</span>
                                                    </p>
                                                    <p className="text-sm text-gray-600">{formatarReais(c.valor)}</p>
                                                    {c.sinal === 'acima' && (
                                                        <p className="text-xs text-gray-500">{c.alertas.find((a) => a.includes('acima'))}</p>
                                                    )}
                                                    {c.sinal === 'atencao' && (
                                                        <p className="text-xs text-lassa-vermelho">{c.alertas.find((a) => a.includes('voltou'))}</p>
                                                    )}
                                                </div>
                                                <span className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${COR_SINAL[c.sinal]}`}>
                                                    {c.sinal}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {habituais.length > 0 && (
                                    <div className="pt-2 border-t">
                                        <button
                                            type="button"
                                            onClick={() => setMostrarHabituais((v) => !v)}
                                            className="text-sm text-lassa-azul"
                                        >
                                            {mostrarHabituais ? '− esconder' : '+ mostrar'} {habituais.length} cliente(s) habitual(is), sem alerta
                                        </button>
                                        {mostrarHabituais && (
                                            <div className="divide-y mt-2">
                                                {habituais.map((c) => (
                                                    <div key={c.codigoCliente} className="py-1.5 flex items-center justify-between gap-3 text-sm">
                                                        <span className="text-gray-700">{c.cliente} — {c.cidade}</span>
                                                        <span className="text-gray-500">{formatarReais(c.valor)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {fatos.length > 0 && (
                                    <div className="pt-2 border-t space-y-1">
                                        <p className="text-sm font-semibold text-gray-700">A memória do WhatsApp sabe disso sobre a rota:</p>
                                        {fatos.map((f, idx) => (
                                            <p key={idx} className="text-sm text-gray-600">{f.fato}</p>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                    {resultado?.tipo === 'simples' && (
                        <div className="border-t pt-4 divide-y">
                            <p className="text-xs text-gray-400 pb-2">
                                (sem conexão com a memória agora — mostrando só o cálculo por cidade)
                            </p>
                            {resultado.dados.cidades.map((c, idx) => (
                                <div key={idx} className="py-3 flex items-center justify-between gap-3 flex-wrap">
                                    <div>
                                        <p className="font-semibold text-gray-800">
                                            {c.cidadeNome}{c.uf ? `/${c.uf}` : ''}
                                            <span className="ml-2 text-sm text-gray-400 font-normal">
                                                {c.totalClientes} cliente(s) · {c.totalNotas} nota(s)
                                            </span>
                                        </p>
                                        <p className="text-sm text-gray-600">
                                            {formatarReais(c.valorTotal)}
                                            {c.minimo != null && ` · mínimo ${formatarReais(c.minimo)}`}
                                        </p>
                                    </div>
                                    {c.atingiuMinimo != null && (
                                        <span className={`text-sm font-semibold px-3 py-1 rounded-full whitespace-nowrap ${
                                            c.atingiuMinimo ? 'bg-green-100 text-green-800' : 'bg-lassa-vermelho/10 text-lassa-vermelho'
                                        }`}>
                                            {c.atingiuMinimo ? 'Bate' : 'Não bate'}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
                    <div>
                        <p className="font-semibold text-gray-700">Montar itinerário sem número de carga</p>
                        <p className="text-sm text-gray-400">
                            Pra quando pedem "veja a rota X" sem carga nenhuma montada ainda.
                        </p>
                    </div>
                    <form onSubmit={avaliarRotaAutomatico} className="flex flex-wrap items-end gap-3">
                        <select
                            className="border border-gray-200 rounded-lg px-3 py-2 w-64 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                            value={rotaEscolhidaId}
                            onChange={(e) => setRotaEscolhidaId(e.target.value)}
                        >
                            <option value="">— escolha a rota —</option>
                            {rotasConhecidas.map((r) => (
                                <option key={r.id} value={r.id}>{r.nome}</option>
                            ))}
                        </select>
                        <button
                            type="submit"
                            disabled={!rotaEscolhidaId || carregandoRota}
                            className="bg-lassa-azul hover:bg-lassa-profundo transition-colors text-white rounded-lg px-4 py-2 disabled:opacity-50"
                        >
                            {carregandoRota ? 'Avaliando...' : 'Avaliar rota'}
                        </button>
                    </form>

                    {erroRota && <p className="text-lassa-vermelho text-sm">{erroRota}</p>}

                    {resultadoRota && (
                        <div className="space-y-3 border-t pt-3">
                            <p className="text-sm text-gray-500">
                                {resultadoRota.totalVendasPendentes} venda(s) pendente(s) encontrada(s)
                            </p>
                            {resultadoRota.aviso && <p className="text-sm text-gray-400">{resultadoRota.aviso}</p>}

                            {resultadoRota.avaliacao.map((c, idx) => (
                                <div key={idx} className="py-2 flex items-center justify-between gap-3 flex-wrap border-t first:border-t-0">
                                    <div>
                                        <p className="font-semibold text-gray-800">{c.cidadeNome}{c.uf ? `/${c.uf}` : ''}</p>
                                        <p className="text-sm text-gray-600">
                                            {formatarReais(c.valorTotal)}{c.minimo != null && ` · mínimo ${formatarReais(c.minimo)}`}
                                        </p>
                                    </div>
                                    {c.atingiuMinimo != null && (
                                        <span className={`text-sm font-semibold px-3 py-1 rounded-full whitespace-nowrap ${
                                            c.atingiuMinimo ? 'bg-green-100 text-green-800' : 'bg-lassa-vermelho/10 text-lassa-vermelho'
                                        }`}>
                                            {c.atingiuMinimo ? 'Bate' : 'Não bate'}
                                        </span>
                                    )}
                                </div>
                            ))}

                            {resultadoRota.itinerario.length > 0 && (
                                <div className="pt-2">
                                    <p className="text-sm font-semibold text-gray-700 mb-1">Itinerário sugerido:</p>
                                    <ol className="text-sm text-gray-600 space-y-1 list-decimal list-inside">
                                        {resultadoRota.itinerario.map((p, idx) => (
                                            <li key={idx}>
                                                {p.clienteNome || `Venda ${p.wibiVdCodigo}`} — {p.cidadeNome}
                                                {p.distanciaKm != null && ` (${p.distanciaKm.toFixed(1)} km da parada anterior)`}
                                            </li>
                                        ))}
                                    </ol>
                                </div>
                            )}
                        </div>
                    )}
                </section>

                <section className="bg-white rounded-xl shadow-sm">
                    <button
                        type="button"
                        onClick={() => setConfigAberta((v) => !v)}
                        className="w-full flex items-center justify-between p-5 text-left"
                    >
                        <span className="font-semibold text-gray-700">⚙ Configurações avançadas</span>
                        <span className="text-gray-400 text-sm">{configAberta ? 'fechar' : 'abrir'}</span>
                    </button>

                    {configAberta && config && (
                        <div className="px-5 pb-5 space-y-6 border-t pt-4">
                            <div className="space-y-3">
                                <p className="font-semibold text-gray-700 text-sm">Calculadora manual (vale a pena entregar?)</p>
                                <form onSubmit={calcular} className="flex flex-wrap items-end gap-3">
                                    <div>
                                        <label className="block text-sm text-gray-600 mb-1">Distância até lá (km, só ida)</label>
                                        <input
                                            className="border border-gray-200 rounded-lg px-3 py-2 w-40 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            value={distanciaKm}
                                            onChange={(e) => setDistanciaKm(e.target.value)}
                                            inputMode="decimal"
                                            placeholder="ex: 15"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        disabled={!distanciaKm}
                                        className="bg-lassa-azul hover:bg-lassa-profundo transition-colors text-white rounded-lg px-4 py-2 disabled:opacity-50"
                                    >
                                        Calcular mínimo
                                    </button>
                                </form>
                                {resultadoMinimo && (
                                    <div className="bg-lassa-leve/10 rounded-lg p-4 space-y-2">
                                        <p className="text-sm text-gray-600">
                                            {resultadoMinimo.distanciaKmIda} km × {config.fator_ida_volta} (ida e volta) ×
                                            R$ {Number(config.custo_km_caminhao).toFixed(2)}/km × {config.margem_multiplicador}x
                                        </p>
                                        <p className="text-xl font-bold text-lassa-profundo">Mínimo: {formatarReais(resultadoMinimo.minimo)}</p>
                                        <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-lassa-leve/30">
                                            <div>
                                                <label className="block text-sm text-gray-600 mb-1">Valor total dessa carga (opcional)</label>
                                                <input
                                                    className="border border-gray-200 rounded-lg px-3 py-2 w-40 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                                    value={valorTotalCarga}
                                                    onChange={(e) => setValorTotalCarga(e.target.value)}
                                                    inputMode="decimal"
                                                    placeholder="ex: 1406"
                                                />
                                            </div>
                                        </div>
                                        {diferencaManual != null && (
                                            <p className={`font-semibold ${diferencaManual >= 0 ? 'text-green-700' : 'text-lassa-vermelho'}`}>
                                                {diferencaManual >= 0
                                                    ? `Vale a pena — passou R$ ${diferencaManual.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                                                    : `Não atingiu — faltam R$ ${Math.abs(diferencaManual).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="space-y-3 border-t pt-4">
                                <p className="font-semibold text-gray-700 text-sm">Custo e margem (só mexe se a diretoria mudar)</p>
                                <form onSubmit={salvarConfig} className="flex flex-wrap items-end gap-4">
                                    <div>
                                        <label className="block text-sm text-gray-600 mb-1">Custo/km (R$)</label>
                                        <input
                                            className="border border-gray-200 rounded-lg px-3 py-2 w-32 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            value={config.custo_km_caminhao}
                                            onChange={(e) => setConfig({ ...config, custo_km_caminhao: e.target.value })}
                                            inputMode="decimal"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm text-gray-600 mb-1">Fator ida/volta</label>
                                        <input
                                            className="border border-gray-200 rounded-lg px-3 py-2 w-24 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            value={config.fator_ida_volta}
                                            onChange={(e) => setConfig({ ...config, fator_ida_volta: e.target.value })}
                                            inputMode="decimal"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm text-gray-600 mb-1">Margem (x)</label>
                                        <input
                                            className="border border-gray-200 rounded-lg px-3 py-2 w-24 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            value={config.margem_multiplicador}
                                            onChange={(e) => setConfig({ ...config, margem_multiplicador: e.target.value })}
                                            inputMode="decimal"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        disabled={salvandoConfig}
                                        className="bg-lassa-azul hover:bg-lassa-profundo transition-colors text-white rounded-lg px-4 py-2 disabled:opacity-50"
                                    >
                                        {salvandoConfig ? 'Salvando...' : 'Salvar'}
                                    </button>
                                </form>
                            </div>

                            <div className="space-y-3 border-t pt-4">
                                <p className="font-semibold text-gray-700 text-sm">Cronograma de regiões</p>
                                <div className="divide-y">
                                    {regioes.length === 0 && <p className="text-sm text-gray-400 py-2">Nenhuma região cadastrada ainda.</p>}
                                    {regioes.map((r) => (
                                        <div key={r.id} className="py-2 flex items-center justify-between gap-3">
                                            <div>
                                                <span className="font-medium text-gray-800 text-sm">{r.nome_regiao}</span>
                                                <span className="ml-2 text-sm text-gray-500">{DIAS[r.dia_semana]}</span>
                                            </div>
                                            <button onClick={() => removerRegiao(r.id)} className="text-sm text-lassa-vermelho">Remover</button>
                                        </div>
                                    ))}
                                </div>
                                <form onSubmit={adicionarRegiao} className="flex flex-wrap items-end gap-3 pt-2 border-t">
                                    <div>
                                        <label className="block text-sm text-gray-600 mb-1">Cidade/região</label>
                                        <input
                                            className="border border-gray-200 rounded-lg px-3 py-2 w-48 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            value={nomeRegiao}
                                            onChange={(e) => setNomeRegiao(e.target.value)}
                                            placeholder="ex: Crateús"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm text-gray-600 mb-1">Dia da semana</label>
                                        <select
                                            className="border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            value={diaRegiao}
                                            onChange={(e) => setDiaRegiao(e.target.value)}
                                        >
                                            {DIAS.map((d, idx) => <option key={idx} value={idx}>{d}</option>)}
                                        </select>
                                    </div>
                                    <button
                                        type="submit"
                                        disabled={!nomeRegiao}
                                        className="bg-lassa-azul hover:bg-lassa-profundo transition-colors text-white rounded-lg px-4 py-2 disabled:opacity-50"
                                    >
                                        + Adicionar
                                    </button>
                                </form>
                            </div>
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}
