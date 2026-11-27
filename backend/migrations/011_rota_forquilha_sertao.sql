-- Rota nova, avaliada pela primeira vez em 2026-11-27 a pedido da
-- Erileila (áudio: rota saindo de FORQUILHA, não de Sobral -- Taperuaba,
-- Aracatiaçu, Santa Quitéria, Catunda, Tamboril, Hidrolândia, Crateús e
-- Novo Oriente; depois ela tirou Santa Quitéria e Catunda por não terem
-- venda nenhuma).
--
-- Mínimo CALCULADO pela distância real (ainda não é valor negociado com
-- a diretoria): o Rodrigo pegou a rota otimizada (ida e volta, saindo e
-- voltando pra Forquilha) usando a IA do Google Maps, com link do mapa
-- confirmando a posição de cada cidade = 615,6 km no total. Fórmula de
-- sempre (mínimo = km_total x custo_km_caminhao x margem_multiplicador,
-- sem multiplicar por 2 de novo porque esse km_total já é ida+volta):
-- 615,6 x 5 x 10 = R$ 30.780,00.
--
-- NÃO inclui Taperuaba de propósito: ela já é parada cadastrada da rota
-- "Forquilha" existente (minimo 4.000) -- como o sistema identifica a
-- rota de cada cidade isoladamente pelo nome, incluir "Taperuaba" aqui
-- também criaria ambiguidade (de qual rota ela seria?). Quando essa
-- viagem ao sertão acontecer de novo junto com Taperuaba, o sistema vai
-- avaliar Taperuaba separado (contra o mínimo da rota Forquilha) e as
-- outras 5 cidades juntas contra o mínimo abaixo -- o Rodrigo soma os
-- dois na mão se precisar do total combinado.
INSERT INTO rotas (nome, minimo_base, observacao) VALUES
    ('Forquilha-Sertão: Aracatiaçu/Hidrolândia/Tamboril/Crateús/Novo Oriente',
     30780,
     'Mínimo CALCULADO por distância real saindo de Forquilha (615,6 km ida e volta, rota otimizada, calculado em 2026-11-27) -- NÃO é valor negociado com a diretoria ainda. Confirmar/ajustar se a diretoria fechar um valor fixo pra essa rota. Taperuaba fica de fora de propósito (ver comentário da migração) -- é avaliada separado, pela rota Forquilha já existente.');
