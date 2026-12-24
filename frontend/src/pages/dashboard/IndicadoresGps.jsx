import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Cartao, Numero, Periodo } from '../../components/torre/Ui';
import { diaMes, hojeLocal, numero, somarDias } from '../../utils/formato';

// Barra simples (uma cor) pra comparar a mesma medida entre semanas.
function Barra({ valor, maximo, texto }) {
    const pct = maximo > 0 ? Math.min(100, (Number(valor) / maximo) * 100) : 0;
    return (
        <div className="flex items-center gap-2" title={texto}>
            <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden min-w-[60px]">
                <div className="h-full rounded-full bg-lassa-azul" style={{ width: `${pct}%` }} />
            </div>
            <span className="w-12 text-right tabular-nums">{texto}</span>
        </div>
    );
}

const media = (lista, campo) => {
    const v = lista.map((s) => Number(s[campo])).filter(Number.isFinite);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export default function IndicadoresGps() {
    const [de, setDe] = useState(() => somarDias(hojeLocal(), -56));
    const [ate, setAte] = useState(() => hojeLocal());
    const [dados, setDados] = useState(null);
    const [clientes, setClientes] = useState([]);

    useEffect(() => {
        setDados(null);
        api.rastreioIndicadores(de, ate).then(setDados).catch(() => setDados({ semanas: [] }));
        api.rastreioClientes(de, ate, 2).then(setClientes).catch(() => setClientes([]));
    }, [de, ate]);

    const semanas = dados?.semanas || [];
    const max = (campo) => Math.max(0, ...semanas.map((s) => Number(s[campo]) || 0));
    const totalCargas = semanas.reduce((s, x) => s + Number(x.cargas), 0);
    const rastreadas = semanas.reduce((s, x) => s + Number(x.cargas_rastreadas), 0);

    return (
        <div className="space-y-5">
            <Periodo de={de} ate={ate} onDe={setDe} onAte={setAte}>
                <p className="text-xs text-gray-400 pb-2">Semanas de segunda a domingo. Tudo medido pelo GPS, sem depender do motorista.</p>
            </Periodo>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <Numero rotulo="Cargas medidas" valor={totalCargas ? `${Math.round((rastreadas / totalCargas) * 100)}%` : '—'} detalhe={`${rastreadas} de ${totalCargas}`} />
                <Numero rotulo="Tempo por cliente (mediana)" valor={media(semanas, 'minutos_mediana_por_cliente') != null ? `${numero(media(semanas, 'minutos_mediana_por_cliente'))} min` : '—'} detalhe="média das semanas" />
                <Numero rotulo="Duração da rota" valor={media(semanas, 'horas_rota_media') != null ? `${numero(media(semanas, 'horas_rota_media'), 1)} h` : '—'} detalhe="saída até a volta" />
                <Numero rotulo="Km por semana" valor={numero(media(semanas, 'km'))} />
                <Numero rotulo="Visitas de 40 min ou mais" valor={numero(media(semanas, 'visitas_40min_ou_mais'))} detalhe="por semana" />
            </div>

            <Cartao titulo="Por semana" subtitulo="% visitados ainda em validação (raio de 300 m e cadastro de coordenadas)">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-xs text-gray-400 text-left">
                            <tr>
                                <th className="px-5 py-2 font-medium">Semana</th>
                                <th className="px-3 py-2 font-medium text-right">Cargas</th>
                                <th className="px-3 py-2 font-medium">Saída média</th>
                                <th className="px-3 py-2 font-medium w-40">Rota (h)</th>
                                <th className="px-3 py-2 font-medium w-40">Km</th>
                                <th className="px-3 py-2 font-medium w-40">Min por cliente (mediana)</th>
                                <th className="px-3 py-2 font-medium w-40">Horas fora de cliente</th>
                                <th className="px-3 py-2 font-medium w-40">% visitados</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {dados === null && <tr><td className="px-5 py-4 text-gray-400" colSpan={8}>Carregando…</td></tr>}
                            {semanas.map((s) => (
                                <tr key={s.semana}>
                                    <td className="px-5 py-2 whitespace-nowrap">{diaMes(s.semana)}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{s.cargas_rastreadas}/{s.cargas}</td>
                                    <td className="px-3 py-2 tabular-nums">{s.saida_media || '—'}</td>
                                    <td className="px-3 py-2"><Barra valor={s.horas_rota_media} maximo={max('horas_rota_media')} texto={numero(s.horas_rota_media, 1)} /></td>
                                    <td className="px-3 py-2"><Barra valor={s.km} maximo={max('km')} texto={numero(s.km)} /></td>
                                    <td className="px-3 py-2"><Barra valor={s.minutos_mediana_por_cliente} maximo={max('minutos_mediana_por_cliente')} texto={numero(s.minutos_mediana_por_cliente)} /></td>
                                    <td className="px-3 py-2"><Barra valor={s.horas_paradas_fora_de_cliente} maximo={max('horas_paradas_fora_de_cliente')} texto={numero(s.horas_paradas_fora_de_cliente)} /></td>
                                    <td className="px-3 py-2"><Barra valor={s.pct_visitados} maximo={100} texto={`${numero(s.pct_visitados)}%`} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Cartao>

            <Cartao titulo="Clientes onde o caminhão fica mais tempo" subtitulo="Pelo menos 2 visitas no período · ordenado pelo tempo total parado">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-xs text-gray-400 text-left">
                            <tr>
                                <th className="px-5 py-2 font-medium">Cliente</th>
                                <th className="px-3 py-2 font-medium">Cidade</th>
                                <th className="px-3 py-2 font-medium text-right">Visitas</th>
                                <th className="px-3 py-2 font-medium text-right">Média por visita</th>
                                <th className="px-3 py-2 font-medium text-right">Maior</th>
                                <th className="px-3 py-2 font-medium text-right">Total (h)</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {clientes.slice(0, 30).map((c) => (
                                <tr key={c.wibi_cl_codigo}>
                                    <td className="px-5 py-2">{c.cliente_nome}{c.tem_vizinho && <span className="text-xs text-gray-400"> · parada compartilhada com vizinho</span>}</td>
                                    <td className="px-3 py-2 text-gray-500">{c.cidade}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{c.visitas}</td>
                                    <td className={`px-3 py-2 text-right tabular-nums ${Number(c.minutos_medio) >= 40 ? 'text-lassa-vermelho font-medium' : ''}`}>{numero(c.minutos_medio)} min</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{numero(c.minutos_maximo)} min</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{numero(c.horas_total, 1)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Cartao>
        </div>
    );
}
