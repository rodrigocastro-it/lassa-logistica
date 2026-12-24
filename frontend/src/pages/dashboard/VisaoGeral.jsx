import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import MapaTorre from '../../components/torre/MapaTorre';
import { BarraEntrega, Cartao, COR, LegendaEntrega, Numero, Selo } from '../../components/torre/Ui';
import { dataPointTrack, hojeLocal, hora, nomeCurto, placaBonita } from '../../utils/formato';

// Distância simples em metros (só pra saber se o caminhão está na base).
function distM(a, b) {
    const r = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * r * Math.asin(Math.sqrt(x));
}

function estadoCaminhao(v, base) {
    if (!v.posicao) return { chave: 'semSinal', rotulo: 'sem sinal' };
    const quando = dataPointTrack(v.posicao.atualizadoEm);
    if (quando && Date.now() - quando.getTime() > 3 * 3600000) return { chave: 'semSinal', rotulo: 'sem sinal há mais de 3 h' };
    if (base && distM(base, { lat: v.posicao.latitude, lng: v.posicao.longitude }) < 400) return { chave: 'base', rotulo: 'na Lassa' };
    if ((v.posicao.velocidadeKmh || 0) > 5) return { chave: 'rodando', rotulo: `rodando a ${Math.round(v.posicao.velocidadeKmh)} km/h` };
    return { chave: 'parado', rotulo: 'parado fora da base' };
}

const rotuloCurto = (v) => (v.motorista ? `${nomeCurto(v.motorista)} (${placaBonita(v.placa)})` : placaBonita(v.placa));

export default function VisaoGeral() {
    const [dados, setDados] = useState(null);
    const [erro, setErro] = useState(null);

    useEffect(() => {
        const carregar = () => api.rastreioFrota().then((d) => { setDados(d); setErro(null); }).catch((e) => setErro(e.message));
        carregar();
        const t = setInterval(carregar, 60000);
        return () => clearInterval(t);
    }, []);

    const hoje = hojeLocal();
    const base = dados?.origem;
    const veiculos = useMemo(
        () => (dados?.veiculos || []).map((v) => ({ ...v, estado: estadoCaminhao(v, base) })),
        [dados, base]
    );
    const motoristaDe = (placa) => {
        const k = (placa || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
        const v = veiculos.find((x) => x.placa.replace(/[^A-Z0-9]/gi, '').toUpperCase() === k);
        return v?.motorista ? nomeCurto(v.motorista) : null;
    };
    const cargasHoje = (dados?.cargasHoje || []).filter((c) => c.data_entrega === hoje || c.em_andamento);
    const emRota = cargasHoje.filter((c) => c.em_andamento);
    const conta = (k) => veiculos.filter((v) => v.estado.chave === k).length;
    const soma = (lista, campo) => lista.reduce((s, c) => s + Number(c[campo] || 0), 0);

    // Os que estão na Lassa ficam fora do mapa (iam empilhar em cima da
    // base) e aparecem listados embaixo dele.
    const naBase = veiculos.filter((v) => v.estado.chave === 'base');
    const semSinal = veiculos.filter((v) => v.estado.chave === 'semSinal');
    const caminhoes = veiculos
        .filter((v) => v.posicao && v.estado.chave !== 'base')
        .map((v) => ({
            lat: v.posicao.latitude,
            lng: v.posicao.longitude,
            rotulo: placaBonita(v.placa),
            nome: nomeCurto(v.motorista),
            cor: COR[v.estado.chave],
            popup: `<b>${v.motorista ? `${nomeCurto(v.motorista)} · ` : ''}${placaBonita(v.placa)}</b><br>${v.estado.rotulo}<br>` +
                (v.carga ? `Carga #${v.carga.wibi_ca_id} · ${v.carga.visitados}/${v.carga.clientes_total} clientes<br>` : '') +
                `<small>posição de ${v.posicao.atualizadoEm || '—'}</small>`
        }));

    const legenda = [
        ['rodando', 'rodando'], ['parado', 'parado fora da base'], ['base', 'na Lassa'], ['semSinal', 'sem sinal']
    ];

    return (
        <div className="space-y-5">
            {erro && <p className="text-sm text-lassa-vermelho">Não consegui carregar a frota: {erro}</p>}
            {dados?.erro && <p className="text-sm text-yellow-700">Point Track: {dados.erro}</p>}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Numero rotulo="Caminhões na rua" valor={conta('rodando') + conta('parado')} detalhe={`${conta('rodando')} rodando · ${conta('parado')} parado${conta('parado') === 1 ? '' : 's'}`} cor={COR.rodando} />
                <Numero rotulo="Na Lassa" valor={conta('base')} detalhe={conta('semSinal') ? `${conta('semSinal')} sem sinal` : 'todos com sinal'} cor={COR.base} />
                <Numero rotulo="Clientes visitados hoje" valor={soma(cargasHoje, 'visitados')} detalhe={`de ${soma(cargasHoje, 'clientes_total')} nas cargas do dia`} cor={COR.visitado} />
                <Numero rotulo="Cargas em rota" valor={emRota.length} detalhe={`${cargasHoje.length} cargas com entrega hoje`} />
            </div>

            <div className="grid lg:grid-cols-5 gap-5">
                <Cartao
                    className="lg:col-span-3"
                    titulo="Frota agora"
                    subtitulo={dados ? `Point Track · atualiza a cada minuto (última às ${hora(dados.atualizadoEm)})` : 'Carregando…'}
                >
                    <div className="p-3">
                        <MapaTorre caminhoes={caminhoes} base={base} altura="460px" />
                        <p className="text-xs text-gray-500 mt-2 px-1">
                            <b className="font-medium text-gray-600">Na Lassa:</b> {naBase.length ? naBase.map(rotuloCurto).join(', ') : 'nenhum'}
                            {semSinal.length > 0 && <> · <b className="font-medium text-gray-600">Sem sinal:</b> {semSinal.map(rotuloCurto).join(', ')}</>}
                        </p>
                        <div className="flex flex-wrap gap-3 text-xs text-gray-500 mt-1 px-1">
                            {legenda.map(([k, t]) => (
                                <span key={k} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COR[k] }} />{t}</span>
                            ))}
                        </div>
                    </div>
                </Cartao>

                <Cartao
                    className="lg:col-span-2"
                    titulo="Entregas de hoje"
                    subtitulo="Medido pelo GPS (atualiza de hora em hora)"
                    acao={<Link to="/dashboard/entregas" className="text-xs text-lassa-azul hover:underline">ver todas</Link>}
                >
                    <div className="px-5 pt-3"><LegendaEntrega /></div>
                    <div className="divide-y max-h-[470px] overflow-y-auto">
                        {cargasHoje.length === 0 && <p className="text-sm text-gray-400 px-5 py-6">Nenhuma carga medida pra hoje ainda.</p>}
                        {cargasHoje.map((c) => (
                            <Link key={c.wibi_ca_id} to={`/dashboard/entregas/${c.wibi_ca_id}`} className="block px-5 py-3 hover:bg-gray-50">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="font-medium text-gray-800 text-sm truncate">
                                        #{c.wibi_ca_id} <span className="text-gray-400 font-normal">· {c.roteiro || 'sem roteiro'}</span>
                                    </p>
                                    <Selo situacao={c.em_andamento ? 'andamento' : c.situacao} />
                                </div>
                                <p className="text-xs text-gray-500 mb-1.5">
                                    {motoristaDe(c.placa_gps || c.placa) && <b className="font-medium text-gray-700">{motoristaDe(c.placa_gps || c.placa)} · </b>}
                                    {placaBonita(c.placa_gps || c.placa)} · saiu {hora(c.saida_base_em)}
                                    {c.retorno_base_em ? ` · voltou ${hora(c.retorno_base_em)}` : ''} · {c.visitados}/{c.clientes_total} clientes
                                </p>
                                <BarraEntrega visitados={c.visitados} naoVisitados={c.nao_visitados} semCoordenada={c.sem_coordenada} />
                            </Link>
                        ))}
                    </div>
                </Cartao>
            </div>
        </div>
    );
}
