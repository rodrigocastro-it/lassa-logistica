import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import LogoLassa from '../LogoLassa';
import { api } from '../../services/api';
import { hora } from '../../utils/formato';

// Torre de controle: menu lateral fixo (recolhível) + barra superior fina.
// O app do motorista (/login, /rota...) não passa por aqui.
const MENU = [
    { grupo: 'Acompanhamento', itens: [
        { to: '/dashboard', fim: true, rotulo: 'Visão geral', icone: 'M3 12l9-9 9 9M5 10v10h14V10' },
        { to: '/dashboard/entregas', rotulo: 'Entregas (GPS)', icone: 'M3 7h11v10H3zM14 10h4l3 3v4h-7M7 19a2 2 0 100-4 2 2 0 000 4zm10 0a2 2 0 100-4 2 2 0 000 4z' },
        { to: '/dashboard/rotas', rotulo: 'Rotas do app', icone: 'M9 20l-6-3V4l6 3m0 13l6-3m-6 3V7m6 10l6 3V7l-6-3m0 13V4' }
    ] },
    { grupo: 'Programação', itens: [
        { to: '/dashboard/planejamento', rotulo: 'Planejamento de carga', icone: 'M4 5h16M4 12h16M4 19h10' },
        { to: '/dashboard/montar', rotulo: 'Montar rota', icone: 'M12 5v14M5 12h14' }
    ] },
    { grupo: 'Resultados', itens: [
        { to: '/dashboard/indicadores-gps', rotulo: 'Indicadores (GPS)', icone: 'M4 20V10m6 10V4m6 16v-7m4 7H2' },
        { to: '/dashboard/indicadores', rotulo: 'Programado × real', icone: 'M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z' },
        { to: '/dashboard/devolucoes', rotulo: 'Devoluções', icone: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3' }
    ] },
    { grupo: 'Cadastro', itens: [
        { to: '/dashboard/motoristas', rotulo: 'Motoristas e caminhões', icone: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM4 21v-1a7 7 0 0114 0v1' },
        { to: '/dashboard/cadastro', rotulo: 'Clientes e endereços', icone: 'M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11zm0-8a3 3 0 100-6 3 3 0 000 6z' }
    ] }
];

function Icone({ d }) {
    return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={d} />
        </svg>
    );
}

export default function LayoutTorre() {
    const [recolhido, setRecolhido] = useState(() => localStorage.getItem('torre_menu_recolhido') === '1');
    const [aberto, setAberto] = useState(false); // celular
    const [status, setStatus] = useState(null);
    const [busca, setBusca] = useState('');
    const navigate = useNavigate();
    const local = useLocation();

    useEffect(() => setAberto(false), [local.pathname]);
    useEffect(() => {
        const carregar = () => api.rastreioStatus().then(setStatus).catch(() => {});
        carregar();
        const t = setInterval(carregar, 60000);
        return () => clearInterval(t);
    }, []);

    function alternar() {
        setRecolhido((r) => {
            localStorage.setItem('torre_menu_recolhido', r ? '0' : '1');
            return !r;
        });
    }

    function buscar(e) {
        e.preventDefault();
        const n = busca.replace(/\D/g, '');
        if (n) navigate(`/dashboard/entregas/${n}`);
        setBusca('');
    }

    const titulo = MENU.flatMap((g) => g.itens)
        .filter((i) => (i.fim ? local.pathname === i.to : local.pathname.startsWith(i.to)))
        .sort((a, b) => b.to.length - a.to.length)[0]?.rotulo || 'Torre de controle';

    const ultima = status?.ultima?.fim || status?.ultima?.terminouEm || status?.ultima?.em;
    const largura = recolhido ? 'lg:w-16' : 'lg:w-60';

    return (
        <div className="min-h-screen bg-lassa-branco">
            {aberto && <div className="fixed inset-0 bg-black/30 z-30 lg:hidden" onClick={() => setAberto(false)} />}
            <aside
                className={`fixed inset-y-0 left-0 z-40 w-60 ${largura} bg-lassa-profundo text-white flex flex-col transition-all
                    ${aberto ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}
            >
                <div className="h-14 flex items-center gap-2 px-3 border-b border-white/10">
                    <div className="bg-white rounded-lg p-1 shrink-0"><LogoLassa className="h-7" comTexto={false} /></div>
                    {!recolhido && (
                        <div className="leading-tight">
                            <p className="font-bold text-sm">Lassa Logística</p>
                            <p className="text-[11px] text-white/60">Torre de controle</p>
                        </div>
                    )}
                </div>
                <nav className="flex-1 overflow-y-auto sem-barra py-2 space-y-3">
                    {MENU.map((g) => (
                        <div key={g.grupo}>
                            {!recolhido && <p className="px-4 pb-1 text-[11px] uppercase tracking-wider text-white/40">{g.grupo}</p>}
                            {g.itens.map((i) => (
                                <NavLink
                                    key={i.to}
                                    to={i.to}
                                    end={i.fim}
                                    title={i.rotulo}
                                    className={({ isActive }) =>
                                        `mx-2 my-0.5 flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                                            isActive ? 'bg-white/15 text-white font-medium' : 'text-white/75 hover:bg-white/10 hover:text-white'
                                        }`
                                    }
                                >
                                    <Icone d={i.icone} />
                                    {!recolhido && <span className="truncate">{i.rotulo}</span>}
                                </NavLink>
                            ))}
                        </div>
                    ))}
                </nav>
                <button
                    onClick={alternar}
                    className="hidden lg:flex items-center gap-3 px-5 py-3 text-xs text-white/60 hover:text-white border-t border-white/10"
                    title={recolhido ? 'Abrir menu' : 'Recolher menu'}
                >
                    <Icone d={recolhido ? 'M9 5l7 7-7 7' : 'M15 19l-7-7 7-7'} />
                    {!recolhido && 'Recolher'}
                </button>
                <p
                    className="px-4 pb-3 pt-1 text-[10px] leading-snug text-white/35"
                    title={`Versão ${__VERSAO__} · Desenvolvido por Rodrigo Castro`}
                >
                    {recolhido ? `v${__VERSAO__.split('.').slice(0, 2).join('.')}` : <>v{__VERSAO__} · Desenvolvido por Rodrigo Castro</>}
                </p>
            </aside>

            <div className={`${recolhido ? 'lg:pl-16' : 'lg:pl-60'} transition-all`}>
                <header className="h-14 bg-white border-b sticky top-0 z-20 flex items-center gap-3 px-4">
                    <button className="lg:hidden text-lassa-profundo" onClick={() => setAberto(true)} aria-label="Abrir menu">
                        <Icone d="M4 6h16M4 12h16M4 18h16" />
                    </button>
                    <h1 className="font-semibold text-lassa-profundo truncate">{titulo}</h1>
                    <div className="ml-auto flex items-center gap-4">
                        <span className="hidden md:inline text-xs text-gray-400">
                            {status?.rodando
                                ? `Atualizando GPS… ${status.atual?.veiculo || ''}`
                                : ultima ? `GPS medido às ${hora(ultima)}` : ''}
                        </span>
                        <form onSubmit={buscar}>
                            <input
                                value={busca}
                                onChange={(e) => setBusca(e.target.value)}
                                inputMode="numeric"
                                placeholder="Buscar carga nº"
                                className="w-36 md:w-44 border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-lassa-leve"
                            />
                        </form>
                    </div>
                </header>
                <main className="p-4 md:p-6">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}
