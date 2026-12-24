import React from 'react';

// Peças visuais da torre: cartão, número de destaque, barra de progresso,
// selo de situação.
export const COR = {
    visitado: '#2F855A',
    nao_visitado: '#C63A3D',
    fora: '#D97706',
    semCoordenada: '#9CA3AF',
    rodando: '#2F855A',
    parado: '#D97706',
    base: '#6B7280',
    semSinal: '#C4C9D0',
    linhas: ['#3C66AC', '#8B5CF6', '#0E9384', '#B54708']
};

export function Cartao({ titulo, subtitulo, acao, children, className = '' }) {
    return (
        <section className={`bg-white rounded-xl shadow-sm ${className}`}>
            {(titulo || acao) && (
                <div className="px-5 py-3 border-b flex items-center justify-between gap-3">
                    <div>
                        {titulo && <p className="font-semibold text-sm text-gray-700">{titulo}</p>}
                        {subtitulo && <p className="text-xs text-gray-400">{subtitulo}</p>}
                    </div>
                    {acao}
                </div>
            )}
            {children}
        </section>
    );
}

export function Numero({ rotulo, valor, detalhe, cor }) {
    return (
        <div className="bg-white rounded-xl shadow-sm px-4 py-3">
            <p className="text-xs text-gray-500">{rotulo}</p>
            <p className="text-2xl font-bold text-lassa-profundo flex items-center gap-2">
                {cor && <span className="w-2.5 h-2.5 rounded-full" style={{ background: cor }} />}
                {valor}
            </p>
            {detalhe && <p className="text-xs text-gray-400 mt-0.5">{detalhe}</p>}
        </div>
    );
}

// Progresso de uma carga: visitados / não visitados, sobre os clientes com
// coordenada (sem coordenada fica à parte, cinza).
export function BarraEntrega({ visitados = 0, naoVisitados = 0, semCoordenada = 0 }) {
    const v = Number(visitados), n = Number(naoVisitados), s = Number(semCoordenada);
    const total = v + n + s;
    if (total === 0) return <div className="h-2 rounded-full bg-gray-100" />;
    const parte = (x) => `${(x / total) * 100}%`;
    return (
        <div className="flex h-2 rounded-full overflow-hidden bg-gray-100 gap-[2px]" title={`${v} visitados · ${n} não visitados · ${s} sem coordenada`}>
            {v > 0 && <div style={{ width: parte(v), background: COR.visitado }} />}
            {n > 0 && <div style={{ width: parte(n), background: COR.nao_visitado }} />}
            {s > 0 && <div style={{ width: parte(s), background: COR.semCoordenada }} />}
        </div>
    );
}

export function LegendaEntrega() {
    const item = (cor, t) => (
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: cor }} />{t}</span>
    );
    return (
        <div className="flex flex-wrap gap-3 text-xs text-gray-500">
            {item(COR.visitado, 'visitado')}
            {item(COR.nao_visitado, 'não visitado')}
            {item(COR.semCoordenada, 'sem coordenada')}
        </div>
    );
}

const SELOS = {
    ok: ['GPS ok', 'bg-green-50 text-green-700'],
    sem_viagem: ['sem viagem', 'bg-yellow-50 text-yellow-700'],
    sem_rastreador: ['sem rastreador', 'bg-gray-100 text-gray-600'],
    sem_placa: ['sem placa', 'bg-gray-100 text-gray-600'],
    andamento: ['em rota', 'bg-blue-50 text-lassa-azul']
};

export function Selo({ situacao }) {
    const [t, c] = SELOS[situacao] || [situacao, 'bg-gray-100 text-gray-600'];
    return <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 whitespace-nowrap ${c}`}>{t}</span>;
}

export function Periodo({ de, ate, onDe, onAte, children }) {
    const campo = 'border border-gray-200 rounded-lg px-3 py-1.5 text-sm';
    return (
        <div className="flex items-end gap-3 flex-wrap">
            <label className="text-xs text-gray-500">De<input type="date" value={de} onChange={(e) => onDe(e.target.value)} className={`${campo} block mt-1`} /></label>
            <label className="text-xs text-gray-500">Até<input type="date" value={ate} onChange={(e) => onAte(e.target.value)} className={`${campo} block mt-1`} /></label>
            {children}
        </div>
    );
}
