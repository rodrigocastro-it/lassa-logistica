-- Pedido do Rodrigo (2026-12-22): registro independente do WiBi pra
-- controlar, cliente por cliente, se o endereço cadastrado já foi
-- conferido contra o GPS real captado na chegada (Point Track) ou ainda
-- não -- feito aos poucos, carga por carga, começando pela rota do dia.
--
-- A captura do GPS na chegada (paradas.chegada_lat/chegada_lng) já
-- existia desde a migração 003, mas nunca virava um registro permanente:
-- ficava só naquela parada específica. Essa tabela é o registro por
-- CLIENTE (wibi_cl_codigo), que persiste depois que a carga é entregue --
-- uma vez conferido, não precisa reconferir toda vez que o cliente
-- aparecer numa carga nova.
CREATE TABLE IF NOT EXISTS conferencia_enderecos (
    id SERIAL PRIMARY KEY,
    wibi_cl_codigo INTEGER NOT NULL UNIQUE,
    cliente_nome VARCHAR(150),
    endereco_cadastro VARCHAR(500),
    latitude_cadastro NUMERIC(10,7),
    longitude_cadastro NUMERIC(10,7),
    latitude_conferida NUMERIC(10,7),
    longitude_conferida NUMERIC(10,7),
    distancia_km NUMERIC(8,3),
    -- pendente: ainda não chegou nenhuma vez com GPS capturado.
    -- conferido: GPS da chegada bateu perto do cadastro (dentro da tolerância).
    -- divergente: GPS da chegada ficou longe do cadastro -- candidato a
    -- correção manual no WiBi (o sistema NUNCA corrige sozinho, só sinaliza).
    status VARCHAR(20) NOT NULL DEFAULT 'pendente',
    carga_id_conferencia INTEGER REFERENCES cargas(id),
    conferido_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conferencia_status ON conferencia_enderecos(status);
