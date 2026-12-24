# Histórico de versões

A versão aparece no rodapé do menu da torre de controle e vem do campo
`version` de `frontend/package.json`. A cada entrega, aumente a versão
lá e registre aqui o que mudou.

- **Maior** (3.0.0): mudança grande de tela ou de forma de trabalhar.
- **Média** (2.1.0): função nova.
- **Menor** (2.0.1): correção.

## 2.1.1 (24/12/2026)

- Menu lateral sem a barra de rolagem aparente (continua rolando com o
  mouse ou o dedo) e itens um pouco mais juntos, pra caber em telas menores.

## 2.1.0 (24/12/2026)

- Nome do motorista no mapa da frota, com a placa menor embaixo. O nome vem,
  nesta ordem, da Point Track (se identificar o motorista), de quem assumiu
  a rota no app no dia, ou da tela nova "Motoristas e caminhões", onde a
  logística diz quem dirige cada caminhão.

## 2.0.3 (24/12/2026)

- Rastreio: tempo em clientes da carga conta cada parada uma vez. Dois
  clientes vizinhos atendidos na mesma parada somavam o tempo em dobro
  (carga 28611 tinha mais minutos em clientes do que tempo de rota). O
  tempo de cada cliente continua igual.

## 2.0.2 (24/12/2026)

- Rastreio: um caminhão só entra como extra numa carga se a viagem dele não
  for a viagem principal de outra carga. Antes, caminhão fazendo a própria
  carga na mesma cidade e parando perto de dois clientes aparecia como se
  tivesse levado parte da carga (carga 28611, conferido com a Nina).

## 2.0.1 (24/12/2026)

- Placas dos caminhões extras da carga com traço (PNU-7892), como as demais.

## 2.0.0 (24/12/2026)

- Torre de controle nova: menu lateral, mapa da frota ao vivo, entregas
  do dia pelo GPS, detalhe da carga com trajeto real e linha do tempo,
  indicadores semanais e clientes com endereço a corrigir.
- Rastreio automático pelo GPS (Point Track), sem depender do motorista:
  descobre qual caminhão fez cada carga, inclusive carga dividida em mais
  de um caminhão.

## 1.0.0

- App do motorista, montagem de rota, planejamento de carga, indicadores
  de programado × real e devoluções.
