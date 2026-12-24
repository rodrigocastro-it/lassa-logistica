import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import MapaTorre from '../../components/torre/MapaTorre';
import { BarraEntrega, Cartao, COR, Numero, Selo } from '../../components/torre/Ui';
import { diaHora, diaMes, hora, mesmaPlaca, minutos, numero, placaBonita, listaPlacas } from '../../utils/formato';

const dinheiro = (v) => (v == null ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

// Detalhe de uma carga pelo GPS: trajeto real, clientes coloridos e a
// linha do tempo (chegada, saída, tempo parado, paradas fora de cliente).
export default function CargaGps() {
    const { caId } = useParams();
    const [carga, setCarga] = useState(null);
    const [erro, setErro] = useState(null);
    const [trajetos, setTrajetos] = useState([]);
    const [base, setBase] = useState(null);

    useEffect(() => {
        setCarga(null); setErro(null); setTrajetos([]);
        api.rastreioCarga(caId).then(setCarga).catch((e) => setErro(e.message));
        api.rastreioTrajeto(caId).then((r) => setTrajetos(r.trajetos || [])).catch(() => {});
        api.rastreioFrota().then((r) => setBase(r.origem)).catch(() => {});
    }, [caId]);

    const linhaDoTempo = useMemo(() => {
        if (!carga) return [];
        const itens = carga.visitas
            .filter((v) => v.situacao === 'visitado')
            .map((v) => ({ tipo: 'cliente', em: v.chegada_em, v }));
        for (const p of carga.paradas || []) {
            if (p.tipo === 'fora_de_cliente' && Number(p.minutos) >= 10) itens.push({ tipo: 'fora', em: p.inicio_em, p });
        }
        return itens.sort((a, b) => new Date(a.em) - new Date(b.em));
    }, [carga]);

    if (erro) {
        return (
            <div className="space-y-3">
                <Link to="/dashboard/entregas" className="text-sm text-lassa-azul">← Entregas</Link>
                <p className="text-gray-500">Carga #{caId}: {erro}</p>
            </div>
        );
    }
    if (!carga) return <p className="text-gray-400">Carregando carga #{caId}…</p>;

    const placas = trajetos.map((t) => t.placa);
    const corDaPlaca = (p) => COR.linhas[Math.max(0, placas.findIndex((x) => mesmaPlaca(x, p))) % COR.linhas.length];
    const pontos = [
        ...carga.visitas
            .filter((v) => v.latitude != null && v.situacao !== 'sem_coordenada')
            .map((v) => ({
                lat: Number(v.latitude),
                lng: Number(v.longitude),
                cor: v.situacao === 'visitado' ? COR.visitado : COR.nao_visitado,
                dica: v.cliente_nome,
                popup: `<b>${v.cliente_nome}</b><br>${v.cidade || ''}<br>` +
                    (v.situacao === 'visitado'
                        ? `Chegou ${hora(v.chegada_em)} · saiu ${hora(v.saida_em)} (${minutos(v.minutos_parado)})`
                        : `Não visitado${v.distancia_m ? ` · parada mais perto a ${numero(v.distancia_m / 1000, 1)} km` : ''}`)
            })),
        ...(carga.paradas || [])
            .filter((p) => p.tipo === 'fora_de_cliente' && Number(p.minutos) >= 10)
            .map((p) => ({
                lat: Number(p.latitude), lng: Number(p.longitude), cor: COR.fora, raio: 5,
                dica: `Parada fora de cliente · ${minutos(p.minutos)}`,
                popup: `Parada fora de cliente<br>${hora(p.inicio_em)} a ${hora(p.fim_em)} (${minutos(p.minutos)})`
            }))
    ];
    const linhas = trajetos.map((t) => ({ pontos: t.pontos, cor: corDaPlaca(t.placa) }));
    const naoVisitados = carga.visitas.filter((v) => v.situacao === 'nao_visitado');
    const semCoordenada = carga.visitas.filter((v) => v.situacao === 'sem_coordenada');
    const tempoRota = carga.saida_base_em && carga.retorno_base_em
        ? (new Date(carga.retorno_base_em) - new Date(carga.saida_base_em)) / 60000 : null;

    return (
        <div className="space-y-5">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <Link to="/dashboard/entregas" className="text-sm text-lassa-azul">← Entregas</Link>
                    <h2 className="text-xl font-bold text-lassa-profundo mt-1 flex items-center gap-2">
                        Carga #{carga.wibi_ca_id} <Selo situacao={carga.em_andamento ? 'andamento' : carga.situacao} />
                    </h2>
                    <p className="text-sm text-gray-500">
                        Entrega {diaMes(carga.data_entrega)} · {carga.roteiro || 'sem roteiro'} · caminhão {placaBonita(carga.placa_gps || carga.placa)}
                        {carga.outras_placas && ` + ${listaPlacas(carga.outras_placas)}`}
                        {carga.placa_gps && carga.placa && !mesmaPlaca(carga.placa, carga.placa_gps) && (
                            <span className="text-yellow-700"> (no WiBi está {placaBonita(carga.placa)})</span>
                        )}
                    </p>
                    {carga.situacao !== 'ok' && carga.observacao && <p className="text-sm text-gray-400">{carga.observacao}</p>}
                </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <Numero rotulo="Saída da Lassa" valor={hora(carga.saida_base_em)} detalhe={carga.saida_base_em ? diaMes(carga.saida_base_em) : ''} />
                <Numero rotulo="Volta" valor={carga.em_andamento ? 'em rota' : hora(carga.retorno_base_em)} detalhe={tempoRota ? `${minutos(tempoRota)} de rota` : ''} />
                <Numero rotulo="Clientes visitados" valor={`${carga.visitados}/${carga.clientes_total}`} detalhe={`${carga.nao_visitados} não visitados · ${carga.sem_coordenada} sem coordenada`} />
                <Numero rotulo="Tempo em clientes" valor={minutos(carga.minutos_em_clientes)} detalhe={`${minutos(carga.minutos_parado_fora)} parado fora de cliente`} />
                <Numero rotulo="Km" valor={numero(carga.km)} detalhe={Number(carga.cargas_na_viagem) > 1 ? `viagem com ${carga.cargas_na_viagem} cargas (rateado)` : ''} />
            </div>

            <Cartao>
                <div className="p-3">
                    <MapaTorre pontos={pontos} linhas={linhas} base={base} altura="440px" chaveEnquadrar={`${carga.wibi_ca_id}-${trajetos.length}`} />
                    <div className="flex flex-wrap gap-3 text-xs text-gray-500 mt-2 px-1">
                        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COR.visitado }} />cliente visitado</span>
                        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COR.nao_visitado }} />não visitado</span>
                        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COR.fora }} />parada fora de cliente (10 min ou mais)</span>
                        {trajetos.map((t) => (
                            <span key={t.placa} className="flex items-center gap-1"><span className="w-4 h-1 rounded" style={{ background: corDaPlaca(t.placa) }} />trajeto {placaBonita(t.placa)}</span>
                        ))}
                        {trajetos.length === 0 && carga.placa_gps && <span>carregando trajeto…</span>}
                    </div>
                </div>
            </Cartao>

            <div className="grid lg:grid-cols-2 gap-5">
                <Cartao titulo="Linha do tempo" subtitulo="Chegada e saída em cada cliente, pelo GPS">
                    <ol className="divide-y">
                        {linhaDoTempo.length === 0 && <li className="px-5 py-4 text-sm text-gray-400">Nenhuma visita medida.</li>}
                        {linhaDoTempo.map((i, n) => i.tipo === 'cliente' ? (
                            <li key={`c${n}`} className="px-5 py-2.5 flex gap-3 text-sm">
                                <span className="w-24 shrink-0 text-gray-500">{hora(i.v.chegada_em)}–{hora(i.v.saida_em)}</span>
                                <span className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0" style={{ background: COR.visitado }} />
                                <span className="flex-1 min-w-0">
                                    <span className="font-medium text-gray-800">{i.v.cliente_nome}</span>
                                    <span className="text-gray-400"> · {i.v.cidade}</span>
                                    {i.v.placa && placas.length > 1 && <span className="text-xs text-gray-400"> · {placaBonita(i.v.placa)}</span>}
                                </span>
                                <span className={`shrink-0 ${Number(i.v.minutos_parado) >= 40 ? 'text-lassa-vermelho font-medium' : 'text-gray-600'}`}>{minutos(i.v.minutos_parado)}</span>
                            </li>
                        ) : (
                            <li key={`f${n}`} className="px-5 py-2 flex gap-3 text-sm bg-orange-50/40">
                                <span className="w-24 shrink-0 text-gray-500">{hora(i.p.inicio_em)}–{hora(i.p.fim_em)}</span>
                                <span className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0" style={{ background: COR.fora }} />
                                <span className="flex-1 text-gray-600">Parada fora de cliente</span>
                                <span className="shrink-0 text-gray-600">{minutos(i.p.minutos)}</span>
                            </li>
                        ))}
                    </ol>
                </Cartao>

                <div className="space-y-5">
                    <Cartao titulo={`Não visitados (${naoVisitados.length})`} subtitulo="Nenhuma parada do caminhão a menos de 300 m do cliente">
                        <ul className="divide-y">
                            {naoVisitados.length === 0 && <li className="px-5 py-4 text-sm text-gray-400">Nenhum.</li>}
                            {naoVisitados.map((v) => (
                                <li key={v.wibi_cl_codigo} className="px-5 py-2.5 text-sm flex justify-between gap-3">
                                    <span><span className="font-medium text-gray-800">{v.cliente_nome}</span><span className="text-gray-400"> · {v.cidade}</span>
                                        {Number(v.canceladas) > 0 && <span className="text-xs text-gray-400"> · {v.canceladas} nota(s) cancelada(s)</span>}
                                    </span>
                                    <span className="text-xs text-gray-500 shrink-0 text-right">
                                        {v.distancia_m != null ? `parada mais perto: ${numero(v.distancia_m / 1000, 1)} km` : ''}
                                        <br />{dinheiro(v.valor_total)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Cartao>
                    {semCoordenada.length > 0 && (
                        <Cartao titulo={`Sem coordenada confiável (${semCoordenada.length})`} subtitulo="Não dá pra saber pelo GPS — corrigir o cadastro">
                            <ul className="divide-y">
                                {semCoordenada.map((v) => (
                                    <li key={v.wibi_cl_codigo} className="px-5 py-2 text-sm">
                                        <span className="text-gray-800">{v.cliente_nome}</span><span className="text-gray-400"> · {v.cidade}</span>
                                        {v.coordenada_generica && <span className="text-xs text-yellow-700"> · coordenada de centro da cidade</span>}
                                    </li>
                                ))}
                            </ul>
                        </Cartao>
                    )}
                    <p className="text-xs text-gray-400">Medido em {diaHora(carga.processado_em)}.</p>
                </div>
            </div>
        </div>
    );
}
