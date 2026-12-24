import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Cartao } from '../../components/torre/Ui';
import { diaMes, nomeCurto, placaBonita } from '../../utils/formato';

// Qual motorista dirige cada caminhão, pra aparecer o nome no mapa. Se a
// Point Track identificar o motorista, ou se ele assumir a rota no app, o
// mapa usa esse nome no lugar deste.
export default function Motoristas() {
    const [lista, setLista] = useState(null);
    const [editando, setEditando] = useState({});
    const [salvando, setSalvando] = useState(null);
    const [aviso, setAviso] = useState(null);

    const carregar = () => api.rastreioMotoristas().then(setLista).catch(() => setLista([]));
    useEffect(() => { carregar(); }, []);

    async function salvar(placa) {
        setSalvando(placa);
        try {
            await api.salvarMotoristaCaminhao(placa, editando[placa] ?? '');
            setEditando((e) => { const n = { ...e }; delete n[placa]; return n; });
            setAviso(`Salvo: ${placaBonita(placa)}`);
            await carregar();
        } catch (err) {
            setAviso(err.message);
        } finally {
            setSalvando(null);
        }
    }

    return (
        <div className="space-y-4 max-w-3xl">
            <p className="text-sm text-gray-500">
                Digite o motorista de cada caminhão. O nome aparece no mapa da Visão geral, com a placa embaixo.
                Se o caminhão trocar de motorista, é só mudar aqui.
            </p>
            {aviso && <p className="text-sm text-green-700">{aviso}</p>}
            <Cartao titulo="Caminhões" subtitulo="Os que fizeram entrega nos últimos 90 dias, os mais usados primeiro">
                <table className="w-full text-sm">
                    <thead className="text-xs text-gray-400 text-left">
                        <tr>
                            <th className="px-5 py-2 font-medium">Placa</th>
                            <th className="px-3 py-2 font-medium">Motorista</th>
                            <th className="px-3 py-2 font-medium text-right">Cargas</th>
                            <th className="px-3 py-2 font-medium">Última</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {lista === null && <tr><td colSpan={4} className="px-5 py-4 text-gray-400">Carregando…</td></tr>}
                        {(lista || []).map((c) => {
                            const valor = editando[c.placa] ?? c.motorista ?? '';
                            const mudou = editando[c.placa] !== undefined && editando[c.placa] !== (c.motorista ?? '');
                            return (
                                <tr key={c.chave}>
                                    <td className="px-5 py-2 font-medium whitespace-nowrap">{placaBonita(c.placa)}</td>
                                    <td className="px-3 py-2">
                                        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); salvar(c.placa); }}>
                                            <input
                                                value={valor}
                                                onChange={(e) => setEditando((x) => ({ ...x, [c.placa]: e.target.value }))}
                                                placeholder="nome do motorista"
                                                className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm w-56 focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                                            />
                                            {mudou && (
                                                <button disabled={salvando === c.placa} className="bg-lassa-azul text-white rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50">
                                                    {salvando === c.placa ? 'Salvando…' : 'Salvar'}
                                                </button>
                                            )}
                                        </form>
                                        {valor && <p className="text-[11px] text-gray-400 mt-0.5">no mapa: {nomeCurto(valor)}</p>}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums">{c.cargas}</td>
                                    <td className="px-3 py-2 text-gray-500">{c.ultima_carga ? diaMes(c.ultima_carga) : '—'}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </Cartao>
        </div>
    );
}
