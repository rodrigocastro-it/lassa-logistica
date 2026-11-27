import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import LogoLassa from '../../components/LogoLassa';

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export default function Planejamento() {
    const [config, setConfig] = useState(null);
    const [salvandoConfig, setSalvandoConfig] = useState(false);

    const [regioes, setRegioes] = useState([]);
    const [nomeRegiao, setNomeRegiao] = useState('');
    const [diaRegiao, setDiaRegiao] = useState('1');

    const [distanciaKm, setDistanciaKm] = useState('');
    const [resultadoMinimo, setResultadoMinimo] = useState(null);
    const [valorTotalCarga, setValorTotalCarga] = useState('');

    const [numeroCarga, setNumeroCarga] = useState('');
    const [avaliacao, setAvaliacao] = useState(null);
    const [carregandoAvaliacao, setCarregandoAvaliacao] = useState(false);
    const [erroAvaliacao, setErroAvaliacao] = useState('');

    const [historico, setHistorico] = useState(null);
    const [carregandoHistorico, setCarregandoHistorico] = useState(false);
    const [erroHistorico, setErroHistorico] = useState('');

    const [viabilidade, setViabilidade] = useState(null);
    const [carregandoViabilidade, setCarregandoViabilidade] = useState(false);
    const [erroViabilidade, setErroViabilidade] = useState('');

    const [rotasConhecidas, setRotasConhecidas] = useState([]);
    const [rotaEscolhidaId, setRotaEscolhidaId] = useState('');
    const [resultadoRota, setResultadoRota] = useState(null);
    const [carregandoRota, setCarregandoRota] = useState(false);
    const [erroRota, setErroRota] = useState('');

    useEffect(() => {
        api.obterConfigCusto().then(setConfig);
        api.listarRegioes().then(setRegioes);
        api.listarRotasConhecidas().then(setRotasConhecidas).catch(() => {});
    }, []);

    async function avaliarRotaAutomatico(e) {
        e.preventDefault();
        if (!rotaEscolhidaId) return;
        setErroRota('');
        setCarregandoRota(true);
        setResultadoRota(null);
        try {
            const resultado = await api.avaliarRotaAutomatico(rotaEscolhidaId);
            setResultadoRota(resultado);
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
            const atualizado = await api.atualizarConfigCusto({
                custoKmCaminhao: config.custo_km_caminhao,
                fatorIdaVolta: config.fator_ida_volta,
                margemMultiplicador: config.margem_multiplicador
            });
            setConfig(atualizado);
        } finally {
            setSalvandoConfig(false);
        }
    }

    async function avaliarCarga(e) {
        e.preventDefault();
        setErroAvaliacao('');
        setCarregandoAvaliacao(true);
        setAvaliacao(null);
        try {
            const resultado = await api.avaliarCarga(parseInt(numeroCarga, 10));
            setAvaliacao(resultado);
        } catch (err) {
            setErroAvaliacao(err.message);
        } finally {
            setCarregandoAvaliacao(false);
        }
    }

    async function compararHistorico() {
        setErroHistorico('');
        setCarregandoHistorico(true);
        setHistorico(null);
        try {
            const resultado = await api.compararHistorico(parseInt(numeroCarga, 10));
            setHistorico(resultado);
        } catch (err) {
            setErroHistorico(err.message);
        } finally {
            setCarregandoHistorico(false);
        }
    }

    async function verificarViabilidade() {
        setErroViabilidade('');
        setCarregandoViabilidade(true);
        setViabilidade(null);
        try {
            const resultado = await api.viabilidadeCarga(parseInt(numeroCarga, 10));
            setViabilidade(resultado);
        } catch (err) {
            setErroViabilidade(err.message);
        } finally {
            setCarregandoViabilidade(false);
        }
    }

    async function calcular(e) {
        e.preventDefault();
        const resultado = await api.calcularMinimo({ distanciaKm: parseFloat(distanciaKm) });
        setResultadoMinimo(resultado);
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

    if (!config) return <p className="p-6 text-center text-gray-400">Carregando...</p>;

    const valorNumerico = parseFloat(valorTotalCarga);
    const diferenca = resultadoMinimo && !isNaN(valorNumerico) ? valorNumerico - resultadoMinimo.minimo : null;

    return (
        <div className="min-h-screen bg-lassa-branco">
            <header className="bg-white border-b sticky top-0 z-10">
                <div className="max-w-4xl mx-auto px-6 py-4 flex items-center gap-3">
                    <LogoLassa className="h-9" />
                    <span className="text-gray-300">|</span>
                    <h1 className="text-lg font-semibold text-gray-700">Planejamento de Carga</h1>
                    <Link to="/dashboard" className="ml-auto text-sm text-lassa-azul">← Acompanhamento de entregas</Link>
                </div>
            </header>

            <main className="max-w-4xl mx-auto px-6 py-6 space-y-6">
                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4 border-2 border-lassa-leve/30">
                    <div>
                        <p className="font-semibold text-gray-700">Avaliar carga por número</p>
                        <p className="text-sm text-gray-400">
                            Digita o número da carga lançada no WiBi — o sistema agrupa os clientes por cidade, soma
                            o valor de cada grupo e já mostra se bateu o mínimo.
                        </p>
                    </div>
                    <form onSubmit={avaliarCarga} className="flex flex-wrap items-end gap-3">
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Número da carga</label>
                            <input
                                className="border border-gray-200 rounded-lg px-3 py-2 w-48 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                value={numeroCarga}
                                onChange={(e) => setNumeroCarga(e.target.value)}
                                inputMode="numeric"
                                placeholder="ex: 27444"
                                autoFocus
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={!numeroCarga || carregandoAvaliacao}
                            className="bg-lassa-azul hover:bg-lassa-profundo transition-colors text-white rounded-lg px-4 py-2 disabled:opacity-50"
                        >
                            {carregandoAvaliacao ? 'Avaliando...' : 'Avaliar'}
                        </button>
                        <button
                            type="button"
                            onClick={compararHistorico}
                            disabled={!numeroCarga || carregandoHistorico}
                            className="bg-white border border-lassa-azul text-lassa-azul hover:bg-lassa-leve/10 transition-colors rounded-lg px-4 py-2 disabled:opacity-50"
                        >
                            {carregandoHistorico ? 'Comparando...' : 'Comparar com histórico'}
                        </button>
                        <button
                            type="button"
                            onClick={verificarViabilidade}
                            disabled={!numeroCarga || carregandoViabilidade}
                            className="bg-white border border-lassa-profundo text-lassa-profundo hover:bg-lassa-leve/10 transition-colors rounded-lg px-4 py-2 disabled:opacity-50"
                        >
                            {carregandoViabilidade ? 'Consultando...' : 'Viabilidade (memória + WiBi)'}
                        </button>
                    </form>

                    {erroAvaliacao && <p className="text-lassa-vermelho text-sm">{erroAvaliacao}</p>}
                    {erroHistorico && <p className="text-lassa-vermelho text-sm">{erroHistorico}</p>}
                    {erroViabilidade && <p className="text-lassa-vermelho text-sm">{erroViabilidade}</p>}

                    {viabilidade && (
                        <div className="border-t pt-4 space-y-3">
                            <p className="text-sm font-semibold text-gray-700">
                                Viabilidade — carga #{viabilidade.carga.numero} ({viabilidade.carga.roteiro || 'sem roteiro'})
                            </p>
                            <p className="text-sm text-gray-600">
                                {viabilidade.resumo.clientes} cliente(s) · valor R$ {viabilidade.resumo.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                {viabilidade.resumo.mediaValorParecidas != null && (
                                    <> · média das cargas parecidas: R$ {viabilidade.resumo.mediaValorParecidas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</>
                                )}
                                {viabilidade.resumo.lotacao != null && <> · lotação {viabilidade.resumo.lotacao}%</>}
                            </p>

                            <div className="divide-y">
                                {viabilidade.clientes.map((c) => (
                                    <div key={c.codigoCliente} className="py-2 flex items-start justify-between gap-3 flex-wrap">
                                        <div>
                                            <p className="font-medium text-gray-800">
                                                {c.cliente} <span className="text-sm text-gray-400 font-normal">— {c.cidade}</span>
                                            </p>
                                            <p className="text-sm text-gray-600">
                                                R$ {c.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                                {c.mediaAnterior != null && ` · média anterior R$ ${c.mediaAnterior.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                                {` · ${c.vezesNasParecidas}/${c.cargasParecidas} cargas parecidas`}
                                            </p>
                                            {c.alertas.length > 0 && (
                                                <p className="text-sm text-lassa-vermelho">{c.alertas.join(' · ')}</p>
                                            )}
                                        </div>
                                        <span className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${
                                            c.sinal === 'atencao' ? 'bg-lassa-vermelho/10 text-lassa-vermelho'
                                                : c.sinal === 'novo' ? 'bg-yellow-100 text-yellow-800'
                                                : c.sinal === 'acima' ? 'bg-lassa-leve/20 text-lassa-profundo'
                                                : 'bg-green-100 text-green-800'
                                        }`}>
                                            {c.sinal}
                                        </span>
                                    </div>
                                ))}
                            </div>

                            {viabilidade.cidades.some((c) => c.memoria.length > 0) && (
                                <div className="pt-2 border-t">
                                    <p className="text-sm font-semibold text-gray-700 mb-1">O que a memória do WhatsApp sabe sobre essas cidades:</p>
                                    {viabilidade.cidades.filter((c) => c.memoria.length > 0).map((c) => (
                                        <div key={c.cidade} className="text-sm text-gray-600">
                                            <strong>{c.cidade}:</strong> {c.memoria.map((f) => f.fato).join(' · ')}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {historico && (
                        <div className="border-t pt-4 space-y-3">
                            <p className="text-sm font-semibold text-gray-700">
                                Comparação com {historico.totalCargasComparadas} carga(s) anterior(es) da mesma rota
                            </p>
                            {historico.totalCargasComparadas === 0 ? (
                                <p className="text-sm text-gray-400">Nenhuma carga anterior parecida encontrada no sistema ainda.</p>
                            ) : (
                                <>
                                    <p className="text-sm text-gray-600">
                                        Valor dessa carga: <strong>R$ {historico.valorAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                                        {' · '}Média histórica: <strong>R$ {historico.valorMedioHistorico.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                                        {' · '}
                                        <span className={historico.diferencaPercentual >= 0 ? 'text-green-700' : 'text-lassa-vermelho'}>
                                            {historico.diferencaPercentual >= 0 ? '+' : ''}{historico.diferencaPercentual}%
                                        </span>
                                    </p>
                                    {historico.clientesNovos.length > 0 && (
                                        <div className="text-sm">
                                            <p className="text-gray-500 font-medium">Clientes novos nessa rota:</p>
                                            <p className="text-gray-700">
                                                {historico.clientesNovos.map((c) => `${c.nome} (${c.cidadeNome})`).join(', ')}
                                            </p>
                                        </div>
                                    )}
                                    {historico.clientesRecorrentesAusentes.length > 0 && (
                                        <div className="text-sm">
                                            <p className="text-gray-500 font-medium">Clientes de sempre que não pediram dessa vez:</p>
                                            <p className="text-lassa-vermelho">
                                                {historico.clientesRecorrentesAusentes.map((c) => `${c.nome} (pediu em ${c.vezes}/${historico.totalCargasComparadas})`).join(', ')}
                                            </p>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    )}

                    {avaliacao && (
                        <div className="divide-y border-t">
                            {avaliacao.roteiroNome && (
                                <p className="py-2 text-xs text-gray-400">
                                    Roteiro cadastrado no WiBi: <span className="text-gray-600 font-medium">{avaliacao.roteiroNome}</span>
                                </p>
                            )}
                            {avaliacao.cidades.map((c, idx) => (
                                <div key={idx} className="py-3 flex items-center justify-between gap-3 flex-wrap">
                                    <div>
                                        <p className="font-semibold text-gray-800">
                                            {c.cidadeNome}{c.uf ? `/${c.uf}` : ''}
                                            <span className="ml-2 text-sm text-gray-400 font-normal">
                                                {c.totalClientes} cliente(s) · {c.totalNotas} nota(s)
                                            </span>
                                        </p>
                                        {c.localidadesIncluidas && (
                                            <p className="text-xs text-gray-500">
                                                Rota agrupando: {c.localidadesIncluidas.join(', ')}
                                            </p>
                                        )}
                                        <p className="text-sm text-gray-600">
                                            Valor total: R$ {c.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            {c.distanciaKm != null && ` · ${c.distanciaKm} km de Sobral`}
                                            {c.minimo != null && ` · mínimo R$ ${c.minimo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                        </p>
                                        {c.fonteMinimo && (
                                            <p className="text-xs text-gray-400">
                                                {c.fonteMinimo === 'calculado por distância'
                                                    ? 'mínimo calculado por distância (sem valor real cadastrado pra essa rota)'
                                                    : c.fonteMinimo.startsWith('desvio pra entrar')
                                                    ? c.fonteMinimo
                                                    : `mínimo real cadastrado — ${c.fonteMinimo}`}
                                            </p>
                                        )}
                                        {c.distritosExcluidosPorDesvio && (
                                            <p className="text-xs text-yellow-700">
                                                Não compensa o desvio pra buscar: {c.distritosExcluidosPorDesvio
                                                    .map((d) => `${d.cidadeNome} (desvio de ${d.desvioKm} km, precisaria de R$ ${d.minimoDesvio.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`)
                                                    .join('; ')}
                                            </p>
                                        )}
                                        {c.gpsAproximado && (
                                            <p className="text-xs text-yellow-700">
                                                Nenhum cliente com GPS cadastrado — distância aproximada pelo centro da cidade, não pelo endereço exato.
                                            </p>
                                        )}
                                        {c.semGps && (
                                            <p className="text-sm text-yellow-700">Sem mínimo cadastrado e sem GPS pra calcular por distância.</p>
                                        )}
                                    </div>
                                    {c.atingiuMinimo != null && (
                                        <span className={`text-sm font-semibold px-3 py-1 rounded-full whitespace-nowrap ${
                                            c.atingiuMinimo ? 'bg-green-100 text-green-800' : 'bg-lassa-vermelho/10 text-lassa-vermelho'
                                        }`}>
                                            {c.atingiuMinimo
                                                ? `Bate — passou R$ ${c.diferenca.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                                                : `Não bate — falta R$ ${Math.abs(c.diferenca).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4 border-2 border-lassa-leve/30">
                    <div>
                        <p className="font-semibold text-gray-700">Avaliar rota automaticamente (sem número de carga)</p>
                        <p className="text-sm text-gray-400">
                            Pra quando pedem "veja a viabilidade da rota X" ou "monta o itinerário" em cima da hora:
                            busca sozinho as vendas já lançadas e ainda sem carga nenhuma, avalia se compensa e sugere
                            a ordem de visita. Não cria carga nenhuma — é só uma prévia.
                        </p>
                    </div>
                    <form onSubmit={avaliarRotaAutomatico} className="flex flex-wrap items-end gap-3">
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Rota</label>
                            <select
                                className="border border-gray-200 rounded-lg px-3 py-2 w-64 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                value={rotaEscolhidaId}
                                onChange={(e) => setRotaEscolhidaId(e.target.value)}
                            >
                                <option value="">— escolha —</option>
                                {rotasConhecidas.map((r) => (
                                    <option key={r.id} value={r.id}>{r.nome}</option>
                                ))}
                            </select>
                        </div>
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
                                Período considerado: {resultadoRota.periodo.dataInicio} a {resultadoRota.periodo.dataFim}
                                {' · '}{resultadoRota.totalVendasPendentes} venda(s) pendente(s) encontrada(s)
                            </p>
                            {resultadoRota.aviso && <p className="text-sm text-gray-400">{resultadoRota.aviso}</p>}

                            {resultadoRota.avaliacao.map((c, idx) => (
                                <div key={idx} className="py-2 flex items-center justify-between gap-3 flex-wrap border-t first:border-t-0">
                                    <div>
                                        <p className="font-semibold text-gray-800">{c.cidadeNome}{c.uf ? `/${c.uf}` : ''}</p>
                                        <p className="text-sm text-gray-600">
                                            Valor total: R$ {c.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            {c.minimo != null && ` · mínimo R$ ${c.minimo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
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

                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
                    <div>
                        <p className="font-semibold text-gray-700">Calculadora: vale a pena entregar?</p>
                        <p className="text-sm text-gray-400">
                            Informa a distância (só ida, Sobral até o cliente ou região) e descobre o mínimo que a carga
                            precisa somar pra compensar o custo da viagem.
                        </p>
                    </div>
                    <form onSubmit={calcular} className="flex flex-wrap items-end gap-3">
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Distância até lá (km, só ida)</label>
                            <input
                                className="border border-gray-200 rounded-lg px-3 py-2 w-48 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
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
                        <div className="bg-lassa-leve/10 rounded-lg p-4 space-y-3">
                            <p className="text-sm text-gray-600">
                                {resultadoMinimo.distanciaKmIda} km de ida × {config.fator_ida_volta} (ida e volta) ×
                                R$ {Number(config.custo_km_caminhao).toFixed(2)}/km × {config.margem_multiplicador}x de margem
                            </p>
                            <p className="text-2xl font-bold text-lassa-profundo">
                                Mínimo: R$ {resultadoMinimo.minimo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </p>

                            <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-lassa-leve/30">
                                <div>
                                    <label className="block text-sm text-gray-600 mb-1">Valor total dessa região/carga (opcional)</label>
                                    <input
                                        className="border border-gray-200 rounded-lg px-3 py-2 w-48 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                        value={valorTotalCarga}
                                        onChange={(e) => setValorTotalCarga(e.target.value)}
                                        inputMode="decimal"
                                        placeholder="ex: 1406"
                                    />
                                </div>
                            </div>
                            {diferenca != null && (
                                <p className={`font-semibold ${diferenca >= 0 ? 'text-green-700' : 'text-lassa-vermelho'}`}>
                                    {diferenca >= 0
                                        ? `Vale a pena — passou do mínimo em R$ ${diferenca.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                                        : `Não atingiu o mínimo — faltam R$ ${Math.abs(diferenca).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                </p>
                            )}
                        </div>
                    )}
                </section>

                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
                    <div>
                        <p className="font-semibold text-gray-700">Custo e margem</p>
                        <p className="text-sm text-gray-400">Usado na conta acima. Só mexe aqui se a diretoria mudar os valores.</p>
                    </div>
                    <form onSubmit={salvarConfig} className="flex flex-wrap items-end gap-4">
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Custo por km do caminhão (R$)</label>
                            <input
                                className="border border-gray-200 rounded-lg px-3 py-2 w-36 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                value={config.custo_km_caminhao}
                                onChange={(e) => setConfig({ ...config, custo_km_caminhao: e.target.value })}
                                inputMode="decimal"
                            />
                        </div>
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Fator ida e volta</label>
                            <input
                                className="border border-gray-200 rounded-lg px-3 py-2 w-28 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                value={config.fator_ida_volta}
                                onChange={(e) => setConfig({ ...config, fator_ida_volta: e.target.value })}
                                inputMode="decimal"
                            />
                        </div>
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Margem (x)</label>
                            <input
                                className="border border-gray-200 rounded-lg px-3 py-2 w-28 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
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
                </section>

                <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
                    <div>
                        <p className="font-semibold text-gray-700">Cronograma de regiões</p>
                        <p className="text-sm text-gray-400">Qual cidade/região entrega em qual dia da semana, combinado com a diretoria.</p>
                    </div>

                    <div className="divide-y">
                        {regioes.length === 0 && <p className="text-sm text-gray-400 py-2">Nenhuma região cadastrada ainda.</p>}
                        {regioes.map((r) => (
                            <div key={r.id} className="py-2 flex items-center justify-between gap-3">
                                <div>
                                    <span className="font-medium text-gray-800">{r.nome_regiao}</span>
                                    <span className="ml-2 text-sm text-gray-500">{DIAS[r.dia_semana]}</span>
                                </div>
                                <button onClick={() => removerRegiao(r.id)} className="text-sm text-lassa-vermelho">
                                    Remover
                                </button>
                            </div>
                        ))}
                    </div>

                    <form onSubmit={adicionarRegiao} className="flex flex-wrap items-end gap-3 pt-2 border-t">
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Cidade/região</label>
                            <input
                                className="border border-gray-200 rounded-lg px-3 py-2 w-56 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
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
                                {DIAS.map((d, idx) => (
                                    <option key={idx} value={idx}>{d}</option>
                                ))}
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
                </section>
            </main>
        </div>
    );
}
