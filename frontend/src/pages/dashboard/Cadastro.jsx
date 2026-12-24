import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Cartao, Numero, Periodo } from '../../components/torre/Ui';
import { hojeLocal, numero, somarDias } from '../../utils/formato';

// Clientes cujo endereço no WiBi atrapalha a medição: sem coordenada,
// coordenada genérica (centro da cidade) ou coordenada que fica perto de
// onde o caminhão parou, mas não o bastante (provavelmente um pouco errada).
const ROTULO = {
    'sem coordenada': ['sem coordenada', 'bg-gray-100 text-gray-600'],
    'coordenada genérica': ['centro da cidade', 'bg-yellow-50 text-yellow-700'],
    'coordenada a conferir': ['a conferir', 'bg-blue-50 text-lassa-azul']
};

export default function Cadastro() {
    const [de, setDe] = useState(() => somarDias(hojeLocal(), -60));
    const [ate, setAte] = useState(() => hojeLocal());
    const [lista, setLista] = useState(null);
    const [tipo, setTipo] = useState('');
    const [busca, setBusca] = useState('');

    useEffect(() => {
        setLista(null);
        api.rastreioCadastro(de, ate).then(setLista).catch(() => setLista([]));
    }, [de, ate]);

    const todos = lista || [];
    const conta = (p) => todos.filter((c) => c.problema === p).length;
    const filtrados = todos.filter((c) => (!tipo || c.problema === tipo)
        && (!busca || `${c.cliente_nome} ${c.cidade} ${c.wibi_cl_codigo}`.toLowerCase().includes(busca.toLowerCase())));

    return (
        <div className="space-y-5">
            <Periodo de={de} ate={ate} onDe={setDe} onAte={setAte}>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente ou cidade" className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm w-60" />
            </Periodo>

            <div className="grid grid-cols-3 gap-3">
                {Object.entries(ROTULO).map(([k, [t]]) => (
                    <button key={k} onClick={() => setTipo(tipo === k ? '' : k)} className={`text-left rounded-xl ${tipo === k ? 'ring-2 ring-lassa-azul' : ''}`}>
                        <Numero rotulo={t} valor={lista ? conta(k) : '…'} detalhe={tipo === k ? 'filtrando — clique pra limpar' : 'clique pra filtrar'} />
                    </button>
                ))}
            </div>

            <Cartao titulo="Clientes a corrigir no WiBi" subtitulo="Ordenado por quantas cargas o cliente teve no período — corrigir os primeiros rende mais">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="text-xs text-gray-400 text-left">
                            <tr>
                                <th className="px-5 py-2 font-medium">Código</th>
                                <th className="px-3 py-2 font-medium">Cliente</th>
                                <th className="px-3 py-2 font-medium">Cidade</th>
                                <th className="px-3 py-2 font-medium text-right">Cargas</th>
                                <th className="px-3 py-2 font-medium">Problema</th>
                                <th className="px-3 py-2 font-medium text-right">Parada mais perto</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {lista === null && <tr><td colSpan={6} className="px-5 py-4 text-gray-400">Carregando…</td></tr>}
                            {filtrados.map((c) => {
                                const [t, cls] = ROTULO[c.problema] || [c.problema, 'bg-gray-100'];
                                return (
                                    <tr key={c.wibi_cl_codigo}>
                                        <td className="px-5 py-2 tabular-nums text-gray-500">{c.wibi_cl_codigo}</td>
                                        <td className="px-3 py-2">{c.cliente_nome}</td>
                                        <td className="px-3 py-2 text-gray-500">{c.cidade}</td>
                                        <td className="px-3 py-2 text-right tabular-nums">{c.cargas}</td>
                                        <td className="px-3 py-2"><span className={`text-[11px] font-medium rounded-full px-2 py-0.5 ${cls}`}>{t}</span></td>
                                        <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                                            {c.menor_distancia_m != null && c.problema === 'coordenada a conferir' ? `${numero(c.menor_distancia_m)} m` : ''}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Cartao>
        </div>
    );
}
