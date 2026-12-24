# Roadmap e decisões

Histórico das decisões de produto tomadas fora do código, pra não se perder
na conversa. Segue a mesma regra fundamental do README: nada aqui foi
assumido sem confirmação real com quem faz esse trabalho hoje (Nina, na
torre de controle, ou Jacineuda, no faturamento).

## Objetivo de longo prazo (definido em 2026-10-09)

A ideia combinada com o Rodrigo é expandir aos poucos, testando e validando
cada passo, até cobrir toda a parte de logística:

1. Puxar automaticamente as cargas do dia direto do WiBi.
2. Decidir automaticamente qual venda entra em qual carga.
3. Montar a melhor rota com base em horário/localização.

Sem pular pra frente: cada passo só começa depois do anterior estar
validado em uso real.

## Passo 1 — listar cargas automaticamente (feito, 2026-10-09 a 2026-10-13)

- Confirmado com a Nina o significado de `t_carga.ca_status`: `A` = aberta
  (ainda não despachada), `P` = em rota sendo entregue, `F` = finalizada.
- Confirmado que carga aberta pode ficar de um dia anterior (falta de
  mercadoria etc), por isso o filtro usa `ca_data_entrega <= data`, não `=`.
- Implementado: `GET /dashboard/cargas-wibi` (lista cargas abertas prontas
  pra montar) e `GET /dashboard/cargas-em-entrega` (lista cargas já em rota
  hoje, direto do WiBi, independente de ter sido carregada no nosso sistema
  ou ter motorista logado) — essa segunda resolve o pedido da Nina de não
  precisar mais perguntar pra Jacineuda ou abrir o WiBi só pra saber o que
  tá na rua.
- Validado em produção pela Nina.

## Passo 2 — decidir o que vale a pena entregar e montar a carga (iniciado em 2026-10-17)

A dor real (relatada pelo Rodrigo em 2026-10-17): todo dia a Jacineuda monta
carga por cidade/região, mas trava pra saber se o total daquela região
atingiu o "mínimo" que compensa o custo da viagem. Isso vira uma cadeia de
mensagens no WhatsApp (Jacineuda → Erileila → Rodrigo decide → Jacineuda
ajusta) que atrasa todo mundo, incluindo a Nina esperando pra imprimir o
roteiro. A Roberta por sua vez questiona exclusões cliente a cliente, porque
não leva o custo logístico em conta.

Fórmula confirmada pelo Rodrigo (é a mesma conta que a Erileila faz hoje de
cabeça, só que sem calculadora):

```
mínimo = distância até o cliente (km, só ida) × fator_ida_volta × custo_km_caminhao × margem_multiplicador
```

Exemplo dado: 15km × 2 × 5 × 10 = R$ 1.500.

Confirmado também: o custo por km (`custo_km_caminhao`) e a margem são
fixos pra qualquer caminhão/região — não variam por tipo de veículo (pode
ser questionado no futuro, mas hoje é assim que a diretoria calcula).

Desvio de rota confirmado com exemplo real: saindo de Sobral pra entregar
Miraíma e Itapipoca (rota de ~100km), surgiu uma entrega em Amontada no
meio do caminho — a rota virou Sobral → Miraíma → Amontada → Itapipoca,
com +17km no total. Esse é exatamente o caso que `calcularCustoDesvio`
calcula (inserir B entre A e C). Existe um caso raro, ainda não tratado,
de desvio "sem saída" (A → B → volta pra A → C, quando B não conecta com
o próximo ponto) — combinado que não vale a pena complicar o modelo por
causa disso agora, é raro demais.

Implementado (nova aba "Planejamento de Carga", separada do acompanhamento
de entregas, em `/dashboard/planejamento`):
- `config_custo_logistico` (tabela, singleton): guarda `custo_km_caminhao`,
  `fator_ida_volta`, `margem_multiplicador` editáveis pela torre de
  controle, sem precisar mexer em código se a diretoria mudar os valores.
- `regioes_cronograma` (tabela): cadastro de qual cidade/região entrega em
  qual dia da semana — isso não existe no WiBi, é definido com a diretoria.
- Calculadora manual: informa a distância (ou lat/lng), mostra o mínimo, e
  compara com o valor total informado da região/carga.
- `calcularCustoDesvio` (backend, `custoLogisticoService.js`): fórmula de
  inserção de rota (dist(A,B) + dist(B,C) - dist(A,C)) pra calcular quanto
  custa a mais incluir uma parada que não estava na rota original — ainda
  não exposta na tela, só a API.

**Confirmado em 2026-10-17** (consulta em `INFORMATION_SCHEMA.COLUMNS`):
- Valor da venda: `t_vendas.vd_valortotal`.
- Cidade do cliente: `t_enderecos.cd_id` → `t_cidades.cd_id` (nome em
  `t_cidades.cd_descricao`, UF em `t_cidades.uf_id`).

Implementado com isso: `GET /planejamento/avaliar-carga/:caId` (backend:
`wibiCargaService.getCargaParaAvaliacao` + `custoLogisticoService.avaliarPorCidade`).
Busca a carga pelo número, agrupa as vendas por cidade, soma
`vd_valortotal` de cada grupo, calcula a distância (centróide das
coordenadas do grupo até a origem da Lassa) e o mínimo pela fórmula — e
mostra "bate" ou "não bate, falta R$X" por cidade, direto na aba
Planejamento de Carga. Essa é a parte que resolve de fato a dor relatada
pelo Rodrigo (não é mais só uma calculadora manual).

Quando nenhum cliente de uma cidade tem GPS cadastrado no WiBi (acontece,
viu na prática com Santa Quitéria em 2026-10-17), o sistema geocodifica o
nome da cidade (Nominatim/OpenStreetMap, gratuito, mesmo serviço do mapa)
como aproximação do centro da cidade — marcado na tela como "GPS
aproximado" pra não passar como se fosse o endereço exato do cliente.
Resultado fica em cache (`cidades_geocodificadas`) pra não bater no
serviço de novo pra mesma cidade.

## Mínimos reais da empresa (importado em 2026-10-17/18)

O Rodrigo passou a folha de rotas que a empresa já usa na prática, com os
mínimos pré-definidos com a diretoria pra cada rota/cidade/distrito — isso
é informação real, não mais uma estimativa por distância. Gravado em três
tabelas novas: `rotas` (mínimo base de cada rota, e o "pode ser a partir
de" quando existe), `rotas_combinacoes` (mínimo de uma combinação
específica de cidades dentro da rota, ex: "Itapipoca + Miraíma +
Amontada" = R$11.800) e `rotas_paradas_minimas` (mínimo de uma parada
específica dentro da rota, ex: "Tangente" dentro de Massapê = R$1.400).

`rotasConhecidasService.buscarMinimoConhecido(nomeCidade)` procura nessa
ordem: parada específica → combinação que contenha o nome → mínimo base
da rota. Se achar, esse é o mínimo usado na avaliação (tem prioridade
sobre o cálculo por distância, que vira só um retrocesso genérico quando
não existe valor real cadastrado pra aquela cidade).

Testado rodando as migrações contra um Postgres local antes de ir pra
produção — bateu certinho com os valores confirmados.

**Resolvido em 2026-10-18:** Taperuaba/Bilheira não era conflito, eram
dois valores legítimos pro mesmo lugar, dependendo do contexto — mesma
lógica do cálculo de desvio (ver Passo 3): R$1.000 quando a entrega
"pega carona" numa carga que já inclui a rota Taperuaba, R$4.400 quando é
viagem dedicada só pra lá. Adicionada coluna `minimo_sozinho` em
`rotas_paradas_minimas`; `buscarMinimoConhecido(nome, {sozinho})` escolhe
o valor certo sozinho, baseado em a carga avaliada ter só essa cidade ou
vir acompanhada de outras da mesma rota. Testado de novo contra Postgres
local antes de subir.

**Bug corrigido em 2026-10-21:** o Rodrigo avaliou uma carga real e todas
as cidades vieram "Não bate" — até cidades de rotas já consolidadas e
lucrativas (ex: Camocim, Senador Sá/Uruoca/Martinópole/Granja). Causa: o
WiBi trata cada distrito/localidade como uma "cidade" separada (ex:
"Maceió (Camocim)", "Barroquinha", "Chaval" aparecem como três cidades
diferentes), e a avaliação julgava cada uma isoladamente contra o mínimo
da rota inteira, em vez de somar todas as localidades da mesma rota antes
de comparar. Corrigido: `avaliarPorCidade` agora identifica a qual rota
cadastrada cada localidade pertence (`identificarRotaPorNome`, nova
função) e agrupa por rota antes de julgar "bate"/"não bate" — localidades
sem rota cadastrada continuam avaliadas sozinhas pelo cálculo de
distância, como antes. Também corrigido um bug de correspondência: o WiBi
usa o formato "X (Y)" (Y = município oficial da localidade X), e a busca
antiga não lidava com esse sufixo — agora `rotasConhecidasService` separa
core/parent do nome e tenta o município (mais confiável) antes do nome da
localidade. De quebra, corrigida uma digitação minha: `'Santa Tereziinha'`
→ `'Santa Terezinha'` (migração 008), pra bater com o nome real do WiBi.
Validado rodando os dois clusters reais que o Rodrigo mandou (Camocim:
R$11.921,55 contra mínimo R$10.000 = bate; Senador Sá/Uruoca/Martinópole/
Granja: R$11.393,55 contra R$8.000 = bate; Massapê sozinho: R$255,60
contra R$5.000 = não bate, como esperado) contra Postgres local antes de
subir.

**Refinado em 2026-10-21, segunda rodada:** mesmo com o agrupamento por
rota corrigido, a Erileila apontou que juntar TUDO da rota e comparar
contra o mínimo da rota inteira também está errado -- tem distritozinho
pequeno que, sozinho, não justifica o desvio que o caminhão precisa fazer
pra chegar lá, mesmo que o resto da rota compense. Ela foi clara: "se a
gente colocar tudo junto o valor vai dar, mas quando a gente separa, não
vale a pena o carro ir" -- e também que uma cidade pode ser "passagem"
(no caminho, desvio praticamente zero, ex: Massapê indo pra Camocim) ou
um desvio de verdade que precisa ser julgado sozinho.

Implementado: dentro de uma rota, a cidade-sede (nome sem parênteses, ex:
"Camocim", "Barroquinha") sempre entra na conta -- é parada obrigatória.
Já os distritos (formato "X (Y)" do WiBi, ex: "Maceió (Camocim)") são
testados um a um: monta a cadeia Sobral → cidades-sede em sequência
(mesma otimização usada pra montar rota de verdade, `routeOptimizer.
otimizarSequencia`) → Sobral, e calcula o desvio de inserir cada distrito
no trecho mais barato dessa cadeia (`dist(A,distrito)+dist(distrito,B)-
dist(A,B)`, a mesma fórmula de desvio já confirmada lá no Passo 3). O
mínimo desse distrito é só o custo do desvio (sem o fator ida-e-volta,
que é só pra viagem dedicada) -- se o valor dele não cobrir, ele é
cortado da carga e aparece como item separado na tela (a venda não some,
só não compensa ir buscar agora). Se a rota não tiver nenhuma cidade-sede
com coordenada (só distritos, sem nenhum ponto de referência pra montar a
cadeia), cai no comportamento anterior (todo mundo somado contra o
mínimo da rota, sem teste de desvio individual) -- não dá pra montar
cadeia sem inventar sequência.

Também corrigido, durante os testes, um bug onde o ponto geográfico de
cada cidade calculado (`ponto`) não estava sendo guardado no objeto da
localidade -- fazia o teste de desvio nunca rodar de verdade (sempre
caía como "sem coordenada"), mascarado porque o resultado final parecia
certo mesmo assim nos casos testados antes.

Validado com cenários sintéticos (coordenadas aproximadas, só pra testar
a lógica) contra Postgres local: distrito perto da rota principal (ex:
"Mucambo (Chaval)" a 0,09km de desvio) é incluído de graça; distrito
simulado bem longe do caminho (350km de desvio) é cortado corretamente e
aparece como item isolado "não compensa o desvio". Falta validar com
coordenadas/GPS reais de clientes quando a próxima carga real for
avaliada.

**Ainda não resolvido (fora do escopo de hoje, avisado ao Rodrigo):** o
caso de uma localidade de uma rota "pegar carona" no caminho de OUTRA
rota (ex: Massapê, que é uma rota própria com mínimo R$5.000, mas fica no
caminho físico pra Camocim) -- hoje cada rota nomeada ainda é agrupada e
avaliada isoladamente das outras. Resolver isso exigiria cruzar rotas
diferentes geograficamente, o que é uma mudança maior; fica pra uma
próxima rodada se a Erileila confirmar que isso acontece com frequência
suficiente pra valer a pena.

**Pendências explícitas, não resolvidas ainda (não adivinhar):**
- Cronograma de dias (segunda folha, com motoristas e caminhões): ainda
  não gravado. A leitura por foto gerou dúvida (rotas que pegam mais de
  um dia, ex: Marco/Bela Cruz/Cruz/Jijoca/Preá/Aranaú = terça E quarta).
  Combinado que o Rodrigo manda uma versão mais simples (só rota → dia,
  sem motorista/caminhão) antes de implementar, pra não interpretar
  errado um cronograma real da empresa.

**Ainda não automatizado:**
1. Como saber quais vendas já lançadas ainda **não foram colocadas em
   nenhuma carga** (hoje precisa saber o número da carga de antemão,
   porque a Jacineuda já montou manualmente) — precisa confirmar o
   significado de `t_vendas.vd_status` ou achar o critério certo (ex:
   venda sem registro em `t_carga_vendas`), pra no futuro sugerir cargas
   inteiras a partir do zero, não só avaliar uma carga já montada.
2. Cruzar com `regioes_cronograma` (cronograma de dia da semana por
   região) — o Rodrigo vai passar essa tabela depois.

Só depois dessas duas confirmações dá pra montar a tela que lista
automaticamente "essas vendas pendentes, agrupadas por região, atingiram
ou não o mínimo" — hoje a calculadora já existe, falta ela ser alimentada
sozinha em vez de digitar os números na mão.

## Passo 3 — melhor rota (geografia real, não linha reta)

O otimizador atual (`backend/src/services/routeOptimizer.js`) usa
nearest-neighbor com distância em linha reta (Haversine), não rota real de
rua. Funciona pra ordenar paradas de forma razoável, mas não sabe de
mão-de-direção, sentido de via, nem calcula km/tempo reais de estrada.

### Avaliado e descartado por ora (2026-10-13): Google Maps Platform

O Rodrigo testou o assistente de IA embutido no Google Maps (Gemini) pra
montar itinerário e perguntou se dava pra integrar isso no app.

Conclusão:
- O assistente de chat do Maps não é um produto integrável — é um recurso
  de consumidor, não uma API.
- As APIs reais equivalentes (Routes API, Route Optimization API) resolvem
  o problema de verdade, incluindo rota real de rua e restrições de
  caminhão, mas **exigem cadastro de cartão de crédito** mesmo pra usar só
  a cota gratuita, com risco de cobrança automática se o uso passar do
  limite.
- Dado que o sistema inteiro foi construído até agora sem nenhum custo
  (OpenStreetMap, Leaflet), e o volume de cargas da Lassa é baixo, decidido
  **não integrar por enquanto**. Fica anotado como melhoria futura a
  avaliar com calma, não descartada de vez.
- Alternativa gratuita sem cartão, se um dia for necessária: self-hospedar
  o OSRM (motor de rotas open source) com um perfil de caminhão — mais
  trabalho técnico de infraestrutura, mas sem custo recorrente nem risco de
  cobrança surpresa.

## Indicadores de Entrega (reunião semanal, pedido da Zuleika em 2026-11-11)

A Zuleika (alinhada com a Roberta) pediu uma reunião semanal de
acompanhamento de entregas, com: rota (cidades), placa, motorista, dia/hora
programado e real de saída, km da saída, pedidos (notas), ocorrências,
dia/hora programado e real de chegada, se voltou com pedido não entregue.

Confirmado com o Rodrigo em 2026-11-13 (sem adivinhar processo):
- O horário/dia **programado** é digitado por quem monta a carga
  (Jacineuda/Nina) -- novos campos `programado_saida_em` /
  `programado_chegada_em` em `cargas`, editáveis a qualquer momento via
  `PATCH /dashboard/rotas/:id/programado` (tela: `DashboardRotaDetalhe`).
- "Km da saída" é o **hodômetro do caminhão**, digitado pelo motorista
  (não dá pra capturar automaticamente) -- novo campo
  `saida_hodometro_km`. O app do motorista agora pede essa leitura antes
  de mostrar a rota, toda vez que uma carga ainda não tem `saida_em`
  registrado (`PATCH /cargas/:id/saida`, idempotente via COALESCE pra não
  sobrescrever se reabrir o app).
- "Se voltou com pedido" é um status **novo e separado** de "problema":
  problema = ocorrência durante a entrega (ex: trânsito, atraso); não
  entregue = o pedido simplesmente não foi deixado e voltou no caminhão.
  Novo status `nao_entregue` em `paradas` (com `nao_entregue_motivo` e
  `nao_entregue_em`), com botão próprio no app do motorista
  (`DetalheCliente`), separado do botão "Problema".

Migração: `010_indicadores_entrega.sql`.

Implementado:
- `retorno_em` em `cargas`, gravado automaticamente ao finalizar a rota
  (`PATCH /cargas/:id/finalizar`) -- é a chegada real de volta na empresa,
  diferente da chegada no último cliente.
- `GET /dashboard/indicadores?inicio=&fim=` -- uma linha por carga no
  período, com tudo acima agregado (pedidos, ocorrências, não entregues).
  As cidades da rota vêm do WiBi (mesmo serviço do Planejamento de Carga,
  `wibiCargaService.getCargaParaAvaliacao`) -- se o WiBi falhar pra uma
  carga específica, ela ainda aparece no relatório, só sem a lista de
  cidades (best-effort).
- `GET /dashboard/indicadores/exportar` -- CSV pra levar pra reunião
  (Excel/Google Sheets), mesmo padrão do exportar de rota que já existia.
- Tela nova `/dashboard/indicadores` com filtro de período e os mesmos
  números, pra consulta rápida sem precisar abrir o CSV.

Testado contra Postgres local (migração + query de agregação com dados
sintéticos) e o servidor real subindo sem erro antes de ir pro ar.

**Ainda não resolvido:** a torre de controle hoje só define o programado
depois que a carga já foi montada (na tela de detalhe) -- não dá pra
definir programado ANTES de montar a carga no WiBi, porque a carga local
só existe depois de montada. Se isso for um problema na prática, pode
precisar de uma tabela de "programação" separada da carga em si.

## Devoluções (torre de controle), pedido do Rodrigo em 2026-11-13

A Nina (supervisora da logística) já mantinha um controle de devoluções
num caderninho e numa planilha (que ela ia atualizando e mandando no
grupo do WhatsApp) -- colunas ROTA, QUANTIDADE, VALOR, MOTIVO, por período
(ex: "29/06 à 04/07"). O Rodrigo pediu pra trazer isso pro sistema: a
torre de controle também poder registrar devolução, como reforço de
quando o motorista esquecer de marcar no app -- mas a obrigação de marcar
continua sendo do motorista, a Nina só supervisiona/confere.

Decisão de design: em vez de criar um registro solto desconectado dos
dados reais (ex: uma tabela de texto livre tipo a planilha), reaproveitei
o mesmo status `nao_entregue` já implementado nas paradas (pedido da
Zuleika, ver seção acima) -- a torre agora também pode marcar uma parada
existente como "não entregue" (`PATCH /dashboard/paradas/:id/nao-entregue`,
botão na tela de detalhe da rota). Isso mantém uma fonte única de verdade
(a mesma parada/venda real), em vez de duplicar informação numa planilha
paralela.

O relatório (`GET /dashboard/devolucoes`, + `/exportar` em CSV, tela
`/dashboard/devolucoes`) agrupa automaticamente as paradas "não entregue"
por **rota** (não por cidade/distrito isolado -- reaproveita
`identificarRotaPorNome`, o mesmo matching usado no Planejamento de
Carga), somando quantidade e valor (puxado do WiBi, `vd_valortotal`) e
listando os motivos -- no mesmo formato da planilha da Nina, só que
calculado automaticamente a partir do que já está registrado, sem
precisar compilar à mão.

Testado com dados sintéticos (stub do WiBi) contra Postgres local: bateu
exatamente o formato/valores da planilha real da Nina (ex: Santana R$152
"CLIENTE FECHADO", Massapê R$221,20 "CLIENTE NÃO FOI BUSCAR").

**Ainda não resolvido:** se uma devolução não tiver nenhuma venda
associada no WiBi que bata com a localidade (ex: pedido duplicado que não
é bem uma "devolução de produto"), ela cai em "Sem cidade identificada"
-- não tentei adivinhar categoria nenhuma pra esses casos.

## Comparação com histórico (pedido do Rodrigo em 2026-11-27)

A diretoria/comercial sempre pedem em cima da hora "veja a viabilidade da
rota X" ou "monta o itinerário da rota Y", e isso exigia olhar o WiBi
cidade por cidade na mão. O Rodrigo sugeriu o próprio atalho: como uma
carga quase nunca é a primeira vez (os mesmos clientes se repetem),
comparar com cargas parecidas já carregadas no sistema ajuda a decidir
mais rápido.

Implementado: `GET /planejamento/comparar-historico/:caId` (serviço
`historicoRotaService.compararComHistorico`) — pega a carga atual, acha
a(s) rota(s) das cidades dela (reaproveitando `identificarRotaPorNome`),
busca até 8 cargas anteriores **já carregadas no nosso sistema** que
compartilhem alguma rota, e mostra: valor atual x média histórica
(diferença em %), clientes novos nessa rota (nunca vistos antes) e
clientes recorrentes (apareceram em 60%+ das cargas comparadas) que não
pediram dessa vez -- sinal de algo que vale perguntar antes de decidir.
Botão "Comparar com histórico" ao lado de "Avaliar", no Planejamento de
Carga.

Testado com dados sintéticos (stub do WiBi) contra Postgres local: cliente
recorrente ausente e cliente novo identificados corretamente, média e
diferença percentual calculadas certas.

**Limitação importante, avisada ao Rodrigo:** só compara com cargas que
já passaram pelo NOSSO sistema (tabela `cargas` local) -- quanto mais a
empresa usar o app no dia a dia, melhor fica a comparação. Cargas antigas
de antes do sistema existir não entram.

**Esclarecido ao Rodrigo:** não existe uma "IA do Google Maps" integrável
por API -- o que ele viu é um recurso de consumidor, não um produto. As
perguntas que ele queria fazer pra ela (km total da rota, distância entre
dois pontos, tamanho do desvio) já são exatamente o que
`custoLogisticoService` calcula (`calcularMinimo`, `calcularCustoDesvio`,
`distanciaHaversineKm`), expostos em `/planejamento/calcular-minimo` e
`/calcular-desvio` -- não precisa de API paga nenhuma pra isso.

**Pendências levantadas, não resolvidas ainda:**
1. O projeto "lassa-painel-comercial-bd" (repo separado) tem um agente de
   memória que monitora os grupos de WhatsApp da logística/comercial e já
   extrai fatos como `pedido_minimo` por cidade, `rota` (dia da semana),
   `problema_recorrente` etc. (ver `MEMORIA.md` desse repo). Isso poderia
   servir de segunda fonte pra confirmar/atualizar os mínimos cadastrados
   aqui em `rotas_paradas_minimas` -- mas integrar os dois sistemas exige
   acesso de rede ao servidor de produção do painel comercial (URL +
   `MEMORIA_API_TOKEN`), que não está disponível no ambiente onde essas
   mudanças foram desenvolvidas. Fica pra uma próxima rodada, com o
   Rodrigo fornecendo o acesso.
2. Montar o itinerário 100% sozinho (sem o Rodrigo digitar o número da
   carga) ainda depende da mesma pendência mais antiga: confirmar o
   critério de "venda lançada mas ainda sem carga nenhuma" no WiBi
   (`vd_status` ou equivalente) -- sem isso não dá pra saber quais vendas
   pendentes existem pra montar a carga do zero.

## Itinerário/viabilidade automáticos sem número de carga (2026-11-27)

Continuação do pedido anterior: "faz aí o itinerário da rota X" / "avalia
se compensa a rota X" sem o Rodrigo precisar primeiro montar uma carga no
WiBi e me dar o número.

**Descoberta importante antes de implementar:** o projeto irmão
(`lassa-painel-comercial-bd`) já tem uma funcionalidade de viabilidade de
carga mais madura (`GET /api/memoria/cargas/viabilidade`,
`lib/memoria/viabilidadeCarga.js`, criada em 26/11/2026) que:
- usa `t_carga.ro_id -> t_roteiro.ro_descricao` (a rota que o próprio
  WiBi já classifica) em vez de adivinhar pelo nome da cidade;
- compara cargas "parecidas" por **clientes em comum**, não só por rota;
- separa troca/bonificação do valor de venda e ignora venda cancelada;
- já cruza com os fatos da memória do WhatsApp (mínimo, problema
  recorrente) por cidade.

Pra não reinventar isso dentro do lassa-logistica, aproveitei duas coisas
de lá sem duplicar a lógica inteira:
- **`vd_status = 12` = venda cancelada** (confirmado no código de lá) —
  agora excluída de `getCargaParaAvaliacao`, que antes contava o valor de
  vendas canceladas também (inflava o total indevidamente). Corrigido.
- **`t_carga.ro_id`/`t_roteiro.ro_descricao`** agora também é lido e
  devolvido como `roteiroNome` em `getCargaParaAvaliacao` (mostrado na
  tela de avaliar carga) -- não substituiu o `identificarRotaPorNome`
  (que resolve o corte fino por distrito/desvio dentro da mesma rota),
  mas dá mais um sinal confiável de conferência.

Implementado (sem duplicar o `/cargas/viabilidade` do outro projeto,
focado no que falta especificamente aqui -- montar itinerário a partir de
vendas pendentes, que o outro projeto não faz):
- `wibiCargaService.listarVendasSemCarga({dataInicio, dataFim})`: vendas
  já lançadas e que não existem em nenhuma linha de `t_carga_vendas`
  ainda (não precisa adivinhar `vd_status` pra isso -- é literalmente "não
  tem carga", só exclui cancelada).
- `GET /planejamento/avaliar-rota/:rotaId` (`?dataInicio=&dataFim=`,
  padrão: 30 dias atrás até 14 dias à frente): pega as vendas pendentes,
  filtra pelas que pertencem à rota pedida (`identificarRotaPorNome`),
  roda a mesma avaliação de sempre (`avaliarPorCidade` -- mesmo corte de
  desvio por distrito) e sugere um itinerário (`otimizarSequencia`, mesmo
  otimizador usado quando o motorista carrega uma rota de verdade). Não
  cria carga nenhuma, no WiBi ou aqui -- é só uma prévia pra decidir.
- Seção nova "Avaliar rota automaticamente" no Planejamento de Carga:
  escolhe a rota num dropdown e já mostra se compensa + itinerário
  sugerido, sem digitar número de carga nenhum.

Testado de ponta a ponta (dados sintéticos stubando o WiBi) contra
Postgres local: filtrou certo só as vendas da rota escolhida (Camocim),
avaliou certo (Barroquinha+Chaval bate, Maceió sozinho não compensa o
desvio) e devolveu itinerário com sequência e distância.

**Ainda pendente, precisa de decisão/acesso do Rodrigo:**
1. Integrar de verdade com `/api/memoria/fatos` (cruzar mínimo cadastrado
   aqui com o que a memória do WhatsApp já capta) exige acesso de rede ao
   servidor de produção do painel comercial (URL + `MEMORIA_API_TOKEN`) --
   esse ambiente de desenvolvimento não alcança esse servidor.
2. Vale considerar se `/planejamento/avaliar-rota` deveria, no futuro,
   chamar `/api/memoria/cargas/viabilidade` do outro projeto em vez de (ou
   além de) `avaliarPorCidade` local -- unificaria a lógica de "cliente
   novo"/"cliente recorrente que sumiu" num lugar só, já que o outro
   projeto faz isso de forma mais completa (por cliente, não só por
   cidade). Decisão de arquitetura que o Rodrigo precisa validar antes.

## Integração com a viabilidade do outro projeto (2026-11-27, aprovado pelo Rodrigo)

Confirmado: usar o `/api/memoria/cargas/viabilidade` do
`lassa-painel-comercial-bd` em vez de manter uma lógica paralela de
comparação por cliente aqui (ver seção anterior).

Implementado:
- `backend/src/services/memoriaClient.js`: cliente HTTP pro outro
  backend (`buscarViabilidadeCarga`, `buscarFatos`). Sempre tolerante a
  falha -- se `MEMORIA_API_URL` não estiver configurada, ou o outro
  serviço estiver fora do ar/der timeout (8s), devolve `null` em vez de
  derrubar a avaliação local, que continua funcionando sozinha com ou sem
  a memória disponível.
- `GET /planejamento/viabilidade/:caId` -- proxy fino pro endpoint de
  lá, devolvendo 503 com mensagem clara se não estiver configurado.
- `docker-compose.yml`: `extra_hosts: host.docker.internal:host-gateway`
  no backend -- os dois projetos rodam em containers Docker separados na
  mesma instância, então precisa dessa rota especial pra um alcançar o
  outro (mesmo padrão que o painel comercial já usa pro caminho inverso,
  ver `LOGISTICA_API_URL` no `.env.example` dele).
- Botão novo "Viabilidade (memória + WiBi)" no Planejamento de Carga,
  junto de "Avaliar" e "Comparar com histórico" (mantido -- funciona sem
  depender do outro projeto, serve de fallback leve).

**Configuração necessária em produção** (`backend/.env` do
lassa-logistica, ver `.env.example`):
```
MEMORIA_API_URL=http://host.docker.internal:8787/api/memoria
MEMORIA_API_TOKEN=<o mesmo valor do .env do painel comercial>
```
O token é o que já está (ou vai ser definido) em `MEMORIA_API_TOKEN` no
`.env` do servidor onde o `lassa-painel-comercial-bd` roda -- não é algo
gerado automaticamente, é uma string que o próprio Rodrigo escolhe. Se
estiver em branco lá, as chamadas passam sem token (funciona, mas sem essa
proteção extra); recomendado preencher os dois com o mesmo valor.

Testado: `memoriaClient` não quebra sem configuração nem com o serviço
fora do ar (confirmado com fetch real e mockado); build do frontend
limpo.

## Nova rota cadastrada: Forquilha-Sertão (2026-11-27, caso real da Erileila)

Pedido urgente da Erileila (via Rodrigo): avaliar uma rota saindo de
FORQUILHA (não de Sobral) com Taperuaba, Aracatiaçu, Santa Quitéria,
Catunda, Tamboril, Hidrolândia, Crateús e Novo Oriente -- depois ela
tirou Santa Quitéria e Catunda por não terem venda nenhuma.

Resolvido por fora primeiro (antes de qualquer cadastro): usando a
fórmula de sempre, mas com a distância real saindo de Forquilha em vez
de Sobral (pego com a IA do Google Maps, confirmado com os links do mapa
de cada cidade) -- percurso otimizado ida e volta = 615,6 km, mínimo =
615,6 x 5 x 10 = R$30.780. Valor da carga: R$17.052 (Aracatiaçu 2.280 +
Taperuaba 1.245 + Tamboril 1.145 + Hidrolândia 1.393 + Crateús 6.308 +
Novo Oriente 4.681). **Não compensa** -- falta R$13.728 até na rota mais
curta.

Cadastrado depois (migração `011_rota_forquilha_sertao.sql`): nova rota
"Forquilha-Sertão: Aracatiaçu/Hidrolândia/Tamboril/Crateús/Novo Oriente",
minimo_base R$30.780. **Importante: esse mínimo é CALCULADO por
distância, não negociado com a diretoria ainda** -- diferente de toda
outra rota cadastrada até aqui, que vem da folha de rotas já fechada.
Avisar a Erileila/diretoria pra confirmar/ajustar esse valor se um dia
quiserem fechar um número fixo oficial.

**Decisão de design, documentada pra não confundir no futuro:** Taperuaba
ficou DE FORA dessa nova rota de propósito. Ela já é parada cadastrada da
rota "Forquilha" existente (mínimo R$4.000) -- como o sistema identifica
a rota de cada cidade pelo nome isoladamente (`identificarRotaPorNome`),
incluir "Taperuaba" nas duas rotas ao mesmo tempo criaria ambiguidade (de
qual rota ela seria?). Testado e confirmado: as 5 cidades do sertão
agrupam certinho sob a rota nova (R$30.780), e Taperuaba continua
avaliada separado, pela rota Forquilha de sempre (R$4.000) -- sem
quebrar nada que já funcionava. Se essa viagem ao sertão voltar a
acontecer junto com Taperuaba, o Rodrigo soma os dois mínimos na mão por
enquanto (R$30.780 + R$4.000 = R$34.780 pro total combinado) -- não dá
pra automatizar isso sem repensar a modelagem de "uma cidade pertence a
mais de uma rota conforme o contexto", mesma limitação já documentada
antes pro caso Massapê/Camocim.

**Limitação também documentada:** o mínimo calculado aqui usa a
distância saindo de FORQUILHA, não de Sobral (origem padrão do sistema,
`config/origem.js`) -- isso só funciona porque o valor foi cadastrado
como mínimo FIXO (prioridade sobre o cálculo automático). Se um dia
precisarmos calcular por distância pra uma rota que não sai de Sobral
sem ter um mínimo fixo cadastrado, o sistema vai calcular errado (usando
Sobral como origem sempre) -- ainda não existe suporte a "origem
alternativa por rota".

## Simplificação da UI do Planejamento de Carga (2026-11-27)

Feedback direto do Rodrigo depois de testar com uma carga real (56
clientes): a tela virou "bagunça de tantas funcionalidades" — três
botões (Avaliar / Comparar com histórico / Viabilidade) fazendo coisas
parecidas, texto da memória repetido palavra por palavra pra cada cidade
da mesma rota, lista enorme de 56 clientes sem hierarquia visual. Quem
usa (ele e a Nina, que não entende de sistema) precisa de **simples e
funcional**, não de todas as opções técnicas visíveis o tempo todo.

Mudanças:
- **Um botão só** ("Avaliar"): tenta a Viabilidade (memória + WiBi)
  primeiro; se o painel comercial estiver fora do ar ou sem configurar,
  cai sozinho pro cálculo simples por cidade, sem mostrar erro
  assustador -- só um aviso discreto de que é o modo simples.
- **Clientes "habituais" (sem alerta) ficam escondidos** atrás de um
  "+ mostrar N clientes" -- só aparecem de cara os que merecem atenção
  (novo, acima da média, voltou com devolução). Numa carga de 56
  clientes isso reduziu pra ~17 visíveis por padrão.
- **Fatos da memória deduplicados**: antes repetia o mesmo parágrafo
  gigante da rota uma vez por cidade (6x o mesmo texto); agora aparece
  uma vez só.
- **"Comparar com histórico" removido da tela** (o botão separado, não a
  rota no backend) -- a Viabilidade já cobre o mesmo caso de forma
  melhor (por cliente, não só por cidade), manter os dois só confundia.
- **Calculadora manual, custo/margem e cronograma de regiões** viraram
  uma seção "⚙ Configurações avançadas", fechada por padrão -- raramente
  usada no dia a dia, não precisa competir visualmente com o fluxo
  principal.

A tela principal agora é: número da carga → um botão → resultado. O
"Montar itinerário sem número de carga" continua visível (é um fluxo
diferente, não unificável com o de cima), mas com descrição mais curta.

## Veredito em destaque + correção do "cliente novo" (2026-11-27)

Duas coisas que o Rodrigo pediu depois de testar a carga #28339 real:

**1. Desconfiança sobre os "clientes novos" -- corrigida na raiz.**
O `buscarViabilidadeCarga` (no `lassa-painel-comercial-bd`) só compara
com cargas "parecidas" (que exigem >=3 clientes em comum, dentro de 120
dias) -- um cliente podia comprar sempre, só que numa combinação de
rota/período que nunca batia esse critério, e aparecer como "novo" sem
ser. Corrigido lá (`lib/memoria/viabilidadeCarga.js`): agora, pra cada
cliente marcado "novo" pela comparação estreita, uma segunda consulta
verifica o HISTÓRICO COMPLETO (qualquer carga, qualquer rota, sem limite
de dias). Se achar compra anterior, vira `novo_na_rota` (com alerta
mostrando há quantas cargas e desde quando); só fica `novo` de verdade
quando não há nenhuma compra em lugar nenhum. Testado com pool simulado,
sem precisar do WiBi real.

**2. A tela tinha virado só alertas, sem responder "compensa ou não".**
Antes, o botão só tentava a Viabilidade (rica em alertas de cliente, mas
sem mínimo/veredito nenhum) e só caía pro cálculo de mínimo se a
Viabilidade falhasse. Resultado: quando a Viabilidade funcionava (o caso
normal depois de configurada), a pergunta principal ("vale a pena mandar
essa carga?") não tinha resposta na tela, só uma lista de clientes com
tag de cor.

Agora o botão sempre busca os dois, e cada um tem seu papel bem
definido:
- **Veredito** (`avaliarCarga`, sempre tentado primeiro, baseado em
  mínimo real cadastrado + desvio por distrito): aparece como **card
  grande, verde ou vermelho**, por cidade/rota -- "✓ Compensa (+R$X)" ou
  "✗ Não compensa (falta R$X)", com "⚠ Mas NÃO leva: cidade A, cidade B"
  quando algum distrito não compensa o desvio dentro da rota que bate.
  Essa é a resposta objetiva que o Rodrigo pediu ("compensa, não
  compensa, compensa tudo menos o cliente/cidade X").
- **Atenção por cliente** (`viabilidadeCarga`, opcional): continua
  embaixo, só com quem tem alerta de verdade (novo de verdade, já
  comprou mas noutra rota, valor muito acima do normal, voltou com
  devolução) -- os "habituais" continuam escondidos atrás do "+ mostrar".

Testado: build do frontend limpo; lógica de reclassificação do cliente
novo validada com cenários sintéticos no painel comercial.

## Rastreio automático pelo GPS, sem depender do motorista (2026-12-23)

Dor relatada pelo Rodrigo: o motorista não adere ao app, então chegada,
saída e "não entregue" quase nunca são marcados, e a torre fica cega. A
ideia é medir a rota só pelo GPS do caminhão, independente do motorista.

Confirmado rodando a API real da Point Track em 2026-12-23: o endpoint de
posicionamento com `data_pesquisa` devolve o dia inteiro do veículo
(~1.750 posições, uma a cada ~50 s, com velocidade e ignição), 26 dos 27
rastreados têm rastreador ativo, e o histórico vai pelo menos até
setembro/2026 -- dá pra medir pra trás, não só daqui pra frente.

Implementado (migração `013_rastreio_gps.sql`, serviços
`rastreioAlgoritmo.js` e `rastreioService.js`, rotas em `/api/rastreio`):
- Detecta paradas (velocidade até 5 km/h, 3 min ou mais, no mesmo lugar),
  viagens (saída da cerca da Lassa até a volta; pernoite fora de 6 h ou
  mais separa a viagem) e km rodados.
- Cada viagem vai pra carga do mesmo veículo (data até 1 dia antes/depois)
  cujos clientes mais aparecem nas paradas -- resolve duas cargas no mesmo
  dia, volta na base no meio do dia e pernoite.
- Cliente da carga fica `visitado` (parada a até 300 m da coordenada do
  cadastro ou do GPS conferido em `conferencia_enderecos`), `nao_visitado`
  ou `sem_coordenada`. Guarda chegada, saída e minutos parados. Paradas da
  viagem longe de qualquer cliente ficam como `fora_de_cliente` (almoço,
  posto, ou cadastro errado).
- Não mexe em `cargas`/`paradas` do app: o que o motorista marcar continua
  valendo; isto é a medição independente do GPS.
- Roda sozinho de hora em hora pra ontem e hoje. Histórico:
  `docker compose exec backend npm run rastreio -- 2026-09-01 2026-12-21`.
- Leitura: `GET /api/rastreio/cargas?de=&ate=`, `/cargas/:caId`,
  `/indicadores?de=&ate=` (por semana: % de clientes visitados, tempo
  médio e mediana por cliente, visitas de 40 min ou mais, horas paradas
  fora de cliente, km, horário médio de saída, horas de rota),
  `/clientes?de=&ate=` (onde o caminhão mais perde tempo), `/status`.

**A validar com a Nina antes de virar indicador oficial:** os parâmetros
(3 min, 300 m, cerca de 400 m da Lassa), olhando algumas rotas que ela
conhece. O GPS mostra que o caminhão parou no cliente, não que entregou:
pra entrega/devolução continuam valendo o WiBi e o controle de devoluções.

**Ajustes depois do primeiro histórico real (2026-12-23, 783 cargas de
01/09 a 21/12):**
- A placa da carga no WiBi muitas vezes não é o caminhão que entregou
  (ex.: 581 clientes de cargas da PNR4402 tiveram parada da PNU7892 por
  perto). O rastreio agora baixa o trajeto de toda a frota de entrega e
  cada carga fica com o caminhão que de fato passou nos clientes
  (`rastreio_cargas.placa_gps`); só concorrem veículos que aparecem como
  veículo de carga no WiBi, pra carro de vendedor não contar como entrega.
- Carga acha a viagem até 3 dias depois da data de entrega (carga aberta
  que sai depois).
- Coordenada repetida em 3+ clientes (centro da cidade) e endereço com
  `ed_error` deixam de valer; placa antiga x Mercosul casa com o Point Track.
- `GET /api/rastreio/diagnostico` mostra o que ficou de fora e por quê.

## Torre de controle nova (2026-12-24)

Pedido do Rodrigo: layout novo, com menu lateral e mapa do andamento das
entregas. O app do motorista não mudou e nenhuma tela foi removida.

- Menu lateral fixo (recolhível; no celular abre pelo botão ☰) e barra
  superior com a hora da última medição do GPS e busca por número de carga.
- **Visão geral** (`/dashboard`): mapa da frota ao vivo (Point Track,
  atualiza a cada minuto, cache de 60 s no backend), números do dia e
  entregas de hoje com barra de progresso.
- **Entregas (GPS)** (`/dashboard/entregas`): todas as cargas despachadas,
  com o caminhão que o GPS encontrou (e a placa do WiBi quando diferente).
- **Detalhe da carga** (`/dashboard/entregas/:caId`): trajeto real no mapa,
  clientes coloridos, linha do tempo e não visitados.
- **Indicadores (GPS)** e **Clientes e endereços** (cadastro a corrigir).
- Telas antigas dentro do mesmo layout: Rotas do app (`/dashboard/rotas`),
  Planejamento, Montar rota, Programado × real, Devoluções.
- Backend: `GET /api/rastreio/frota-ao-vivo`, `/cargas/:caId/trajeto`,
  `/cadastro`.
