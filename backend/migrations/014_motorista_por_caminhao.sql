-- Motorista que dirige cada caminhão, pra aparecer o nome no mapa da torre
-- (pedido do Rodrigo em 2026-12-24). Preenchido pela logística na tela
-- "Motoristas" da torre. O mapa usa, nesta ordem: motorista identificado
-- na Point Track, motorista que assumiu a rota no app hoje, este cadastro.
CREATE TABLE IF NOT EXISTS motorista_por_caminhao (
    placa_chave VARCHAR(10) PRIMARY KEY,
    placa VARCHAR(10) NOT NULL,
    motorista VARCHAR(100),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
