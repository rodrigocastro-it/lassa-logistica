import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { BarraEntrega, Cartao, LegendaEntrega, Numero, Selo } from '../../components/torre/Ui';
import { hojeLocal, hora, mesmaPlaca, numero, placaBonita, somarDias, diaMes, listaPlacas } from '../../utils/formato';

// Todas as cargas despachadas no WiBi num período, com o que o GPS mediu.
export default function EntregasGps() {
    const [de, setDe] = useState(() => somarDias(hojeLocal(), -1));
    const [ate, setAte] = useState(() => hojeLocal());
    const [cargas, setCargas] = useState(null);
    const [filtro, setFiltro] = useState('');

    useEffect(() => {
        setCargas(null);
        api.rastreioCargas(de, ate).then(setCargas).catch(() => setCargas([]));
    }, [de, ate]);

    const lista = (cargas || []).filter((c) => {
        if (!filtro) return true;
        const f = filtro.toLowerCase();
        return String(c.wibi_ca_id).includes(f) || (c.roteiro || '').toLowerCase().includes(f)
            || (c.placa || '').toLowerCase().includes(f) || (c.placa_gps || '').toLowerCase().includes(f);
    });
    const soma = (campo) => lista.reduce((s, c) => s + Number(c[campo] || 0), 0);
    const medidas = lista.filter((c) => c.situacao === 'ok');

    return (
        <div className="space-y-5">
            <div className="flex items-end gap-3 flex-wrap">
                <label className="text-xs text-gray-500">De<input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="block mt-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm" /></label>
                <label className="text-xs text-gray-500">Até<input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="block mt-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm" /></label>
                <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Filtrar por carga, roteiro ou placa" className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm w-64" />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Numero rotulo="Cargas" valor={lista.length} detalhe={`${medidas.length} medidas pelo GPS`} />
                <Numero rotulo="Clientes visitados" valor={soma('visitados')} detalhe={`de ${soma('clientes_total')} clientes`} />
                <Numero rotulo="Não visitados" valor={soma('nao_visitados')} detalhe={`${soma('sem_coordenada')} sem coordenada`} />
                <Numero rotulo="Km rodados" valor={numero(medidas.reduce((s, c) => s + Number(c.km || 0), 0))} />
            </div>

            <Cartao titulo="Cargas" subtitulo="A placa mostrada é a do caminhão que o GPS encontrou nos clientes" acao={<LegendaEntrega />}>
                {cargas === null && <p className="text-sm text-gray-400 px-5 py-6">Carregando…</p>}
                {cargas && lista.length === 0 && <p className="text-sm text-gray-400 px-5 py-6">Nenhuma carga nesse período.</p>}
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        {lista.length > 0 && (
                            <thead className="text-xs text-gray-400 text-left">
                                <tr>
                                    <th className="px-5 py-2 font-medium">Carga</th>
                                    <th className="px-3 py-2 font-medium">Caminhão</th>
                                    <th className="px-3 py-2 font-medium">Saída</th>
                                    <th className="px-3 py-2 font-medium">Volta</th>
                                    <th className="px-3 py-2 font-medium text-right">Km</th>
                                    <th className="px-3 py-2 font-medium w-56">Clientes</th>
                                    <th className="px-3 py-2 font-medium" />
                                </tr>
                            </thead>
                        )}
                        <tbody className="divide-y">
                            {lista.map((c) => (
                                <tr key={c.wibi_ca_id} className="hover:bg-gray-50">
                                    <td className="px-5 py-2.5">
                                        <Link to={`/dashboard/entregas/${c.wibi_ca_id}`} className="font-medium text-lassa-azul hover:underline">#{c.wibi_ca_id}</Link>
                                        <p className="text-xs text-gray-500 truncate max-w-[220px]">{diaMes(c.data_entrega)} · {c.roteiro || 'sem roteiro'}</p>
                                    </td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                        {placaBonita(c.placa_gps || c.placa)}
                                        {c.outras_placas && <span className="text-xs text-gray-400"> + {listaPlacas(c.outras_placas)}</span>}
                                        {c.placa_gps && c.placa && !mesmaPlaca(c.placa, c.placa_gps) && (
                                            <p className="text-[11px] text-yellow-700">no WiBi: {placaBonita(c.placa)}</p>
                                        )}
                                    </td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">{hora(c.saida_base_em)}</td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">{c.em_andamento ? 'em rota' : hora(c.retorno_base_em)}</td>
                                    <td className="px-3 py-2.5 text-right">{numero(c.km)}</td>
                                    <td className="px-3 py-2.5">
                                        <BarraEntrega visitados={c.visitados} naoVisitados={c.nao_visitados} semCoordenada={c.sem_coordenada} />
                                        <p className="text-[11px] text-gray-500 mt-1">{c.visitados}/{c.clientes_total} visitados</p>
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <Selo situacao={c.em_andamento ? 'andamento' : c.situacao} />
                                        {c.situacao !== 'ok' && c.observacao && <p className="text-[11px] text-gray-400 max-w-[220px]">{c.observacao}</p>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Cartao>
        </div>
    );
}
