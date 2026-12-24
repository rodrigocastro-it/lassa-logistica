import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CargaAtualProvider } from './context/CargaAtualContext';

import Login from './pages/motorista/Login';
import RotaDoDia from './pages/motorista/RotaDoDia';
import DetalheCliente from './pages/motorista/DetalheCliente';
import Paradas from './pages/motorista/Paradas';
import Mapa from './pages/motorista/Mapa';

import DashboardRotas from './pages/dashboard/DashboardRotas';
import DashboardRotaDetalhe from './pages/dashboard/DashboardRotaDetalhe';
import MontarRota from './pages/dashboard/MontarRota';
import Planejamento from './pages/dashboard/Planejamento';
import Indicadores from './pages/dashboard/Indicadores';
import Devolucoes from './pages/dashboard/Devolucoes';
import LayoutTorre from './components/torre/LayoutTorre';
import VisaoGeral from './pages/dashboard/VisaoGeral';
import EntregasGps from './pages/dashboard/EntregasGps';
import CargaGps from './pages/dashboard/CargaGps';
import IndicadoresGps from './pages/dashboard/IndicadoresGps';
import Cadastro from './pages/dashboard/Cadastro';
import Motoristas from './pages/dashboard/Motoristas';

function RotaPrivada({ children }) {
    const { motorista } = useAuth();
    return motorista ? children : <Navigate to="/login" replace />;
}

export default function App() {
    return (
        <AuthProvider>
          <CargaAtualProvider>
            <BrowserRouter>
                <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route path="/rota" element={<RotaPrivada><RotaDoDia /></RotaPrivada>} />
                    <Route path="/cliente/:cargaId/:clCodigo" element={<RotaPrivada><DetalheCliente /></RotaPrivada>} />
                    <Route path="/paradas" element={<RotaPrivada><Paradas /></RotaPrivada>} />
                    <Route path="/mapa" element={<RotaPrivada><Mapa /></RotaPrivada>} />

                    <Route path="/dashboard" element={<LayoutTorre />}>
                        <Route index element={<VisaoGeral />} />
                        <Route path="entregas" element={<EntregasGps />} />
                        <Route path="entregas/:caId" element={<CargaGps />} />
                        <Route path="rotas" element={<DashboardRotas />} />
                        <Route path="rotas/:id" element={<DashboardRotaDetalhe />} />
                        <Route path="montar" element={<MontarRota />} />
                        <Route path="planejamento" element={<Planejamento />} />
                        <Route path="indicadores" element={<Indicadores />} />
                        <Route path="indicadores-gps" element={<IndicadoresGps />} />
                        <Route path="devolucoes" element={<Devolucoes />} />
                        <Route path="cadastro" element={<Cadastro />} />
                        <Route path="motoristas" element={<Motoristas />} />
                    </Route>

                    <Route path="*" element={<Navigate to="/login" replace />} />
                </Routes>
            </BrowserRouter>
          </CargaAtualProvider>
        </AuthProvider>
    );
}
