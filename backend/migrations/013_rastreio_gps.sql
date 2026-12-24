-- Rastreio automático pelo GPS (Point Track), pedido do Rodrigo em
-- 2026-12-23: o motorista não adere ao app, então chegada, saída, tempo
-- parado e clientes não visitados passam a sair do trajeto do caminhão
-- cruzado com os clientes da carga no WiBi -- sem depender de ninguém
-- marcar nada. Tabelas separadas das `cargas`/`paradas` do app: o que o
-- motorista marcar continua lá, intacto; isto aqui é a medição do GPS.
-- Ver backend/src/services/rastreioAlgoritmo.js e rastreioService.js.

-- Uma linha por carga do WiBi (despachada) já processada.
CREATE TABLE IF NOT EXISTS rastreio_cargas (
    wibi_ca_id INTEGER PRIMARY KEY,
    data_entrega DATE NOT NULL,
    placa VARCHAR(10),
    roteiro VARCHAR(150),
    status_wibi VARCHAR(2),
    -- sem_placa | sem_rastreador | sem_viagem | ok
    situacao VARCHAR(20) NOT NULL,
    saida_base_em TIMESTAMPTZ,
    saiu_da_base BOOLEAN,
    retorno_base_em TIMESTAMPTZ,
    em_andamento BOOLEAN NOT NULL DEFAULT FALSE,
    viagens INTEGER NOT NULL DEFAULT 0,
    km NUMERIC(8,1),
    clientes_total INTEGER NOT NULL DEFAULT 0,
    visitados INTEGER NOT NULL DEFAULT 0,
    nao_visitados INTEGER NOT NULL DEFAULT 0,
    sem_coordenada INTEGER NOT NULL DEFAULT 0,
    minutos_em_clientes NUMERIC(8,1) NOT NULL DEFAULT 0,
    minutos_parado_fora NUMERIC(8,1) NOT NULL DEFAULT 0,
    processado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rastreio_cargas_data ON rastreio_cargas(data_entrega);

-- Quantas cargas do WiBi foram na mesma viagem (caminhão de atacarejo
-- leva várias cargas numa viagem só; km e tempo fora de cliente ficam
-- rateados entre elas).
ALTER TABLE rastreio_cargas ADD COLUMN IF NOT EXISTS cargas_na_viagem INTEGER;
-- Por que a carga ficou sem viagem (ajuda a separar falha de cadastro de
-- caminhão que não saiu).
ALTER TABLE rastreio_cargas ADD COLUMN IF NOT EXISTS observacao TEXT;

-- Uma linha por cliente da carga (as várias notas do mesmo cliente ficam
-- juntas em vd_codigos).
CREATE TABLE IF NOT EXISTS rastreio_visitas (
    id SERIAL PRIMARY KEY,
    wibi_ca_id INTEGER NOT NULL REFERENCES rastreio_cargas(wibi_ca_id) ON DELETE CASCADE,
    wibi_cl_codigo INTEGER NOT NULL,
    cliente_nome VARCHAR(150),
    cidade VARCHAR(150),
    vd_codigos INTEGER[] NOT NULL DEFAULT '{}',
    valor_total NUMERIC(12,2),
    canceladas INTEGER NOT NULL DEFAULT 0,
    -- visitado | nao_visitado | sem_coordenada
    situacao VARCHAR(20) NOT NULL,
    chegada_em TIMESTAMPTZ,
    saida_em TIMESTAMPTZ,
    minutos_parado NUMERIC(8,1) NOT NULL DEFAULT 0,
    paradas INTEGER NOT NULL DEFAULT 0,
    -- visitado: distância da parada mais perto; não visitado: distância
    -- da parada mais perto da viagem (ajuda a achar cadastro errado).
    distancia_m INTEGER,
    -- a mesma parada serviu a mais de um cliente (clientes vizinhos)
    compartilhada BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (wibi_ca_id, wibi_cl_codigo)
);
CREATE INDEX IF NOT EXISTS idx_rastreio_visitas_cliente ON rastreio_visitas(wibi_cl_codigo);

-- Todas as paradas detectadas no trajeto (inclusive na base e sem carga),
-- pra conferência e pra recalcular indicadores sem baixar tudo de novo.
CREATE TABLE IF NOT EXISTS rastreio_paradas (
    id SERIAL PRIMARY KEY,
    placa VARCHAR(10) NOT NULL,
    inicio_em TIMESTAMPTZ NOT NULL,
    fim_em TIMESTAMPTZ NOT NULL,
    minutos NUMERIC(8,1) NOT NULL,
    latitude NUMERIC(10,7) NOT NULL,
    longitude NUMERIC(10,7) NOT NULL,
    ignicao_desligada BOOLEAN,
    -- base | cliente | fora_de_cliente | sem_carga
    tipo VARCHAR(20) NOT NULL,
    wibi_ca_id INTEGER,
    UNIQUE (placa, inicio_em)
);
CREATE INDEX IF NOT EXISTS idx_rastreio_paradas_carga ON rastreio_paradas(wibi_ca_id);

-- Controle do que já foi baixado do Point Track (um dia de um veículo).
CREATE TABLE IF NOT EXISTS rastreio_dias (
    placa VARCHAR(10) NOT NULL,
    data DATE NOT NULL,
    total_posicoes INTEGER,
    erro TEXT,
    processado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (placa, data)
);

-- Cliente cuja coordenada no WiBi é genérica (a mesma de vários outros
-- clientes: centro da cidade, geocodificação falhou).
ALTER TABLE rastreio_visitas ADD COLUMN IF NOT EXISTS coordenada_generica BOOLEAN NOT NULL DEFAULT FALSE;

-- Coordenada do cliente usada na comparação (e de onde veio: endereco,
-- cliente ou conferida), pra conferir cadastro e cruzar com outros caminhões.
ALTER TABLE rastreio_visitas ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7);
ALTER TABLE rastreio_visitas ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7);
ALTER TABLE rastreio_visitas ADD COLUMN IF NOT EXISTS coord_origem VARCHAR(15);
CREATE INDEX IF NOT EXISTS idx_rastreio_paradas_inicio ON rastreio_paradas(inicio_em);

-- Caminhão que de fato fez a carga, pelo GPS (a placa do WiBi muitas
-- vezes não é a do caminhão que entregou).
ALTER TABLE rastreio_cargas ADD COLUMN IF NOT EXISTS placa_gps VARCHAR(10);

-- A mesma carga do WiBi às vezes sai em mais de um caminhão: os outros
-- ficam aqui, e cada cliente visitado guarda a placa de quem passou nele.
ALTER TABLE rastreio_cargas ADD COLUMN IF NOT EXISTS outras_placas TEXT;
ALTER TABLE rastreio_visitas ADD COLUMN IF NOT EXISTS placa VARCHAR(10);
