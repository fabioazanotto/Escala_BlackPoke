# Xmenu Data API: o que descobrimos (somente leitura)

Sem dados pessoais nem tokens. Os tokens ficam só nas variáveis de ambiente da Vercel
(`XMENU_API_URL` e `XMENU_TOKEN_PG`, `_SANTOS`, `_MIYAGI`, `_ABC`). Os códigos das lojas estão em `src/config/lojas.ts`.

## API
- 42 endpoints, todos `GET`, versão v2, caminho `/v2/stores/{storeId}/...`.
- Autenticação: cabeçalho `Authorization: Bearer {token}`; um token por loja.
- Respostas: `{ data, pagination: { limit, offset, returned, hasMore }, meta }`.
- A documentação não informa limite de chamadas.

## O que vale para o painel de vendas
- **Valor e canal só existem em `cash-registers/closed-sales`** (caixas fechados). A data base é a **data do caixa**
  (`register.cashDate`). Cada turno (manhã, tarde, noite) é um caixa; as vendas entram quando o caixa fecha.
- **iFood não é um canal.** O canal só distingue `delivery` e `counter` (balcão). O iFood aparece como entrega com
  `delivery.marketplaceOrderId` preenchido. Regra do app: iFood = entrega com código; Xmenu = entrega sem código; balcão.
- **`/sales` (ao vivo) não serve para faturamento:** traz só id, código externo (= GUID da venda), hora, total e status;
  não traz canal; os totais não batem com os do caixa fechado e o status vem sempre `open`.
- **A hora das vendas de delivery não é a hora do pedido:** pedidos do iFood foram registrados em lote (dezenas de
  vendas no mesmo minuto, no fechamento). Análise por hora seria enganosa; por turno (período do caixa) é confiável.
- **Datas:** `from`/`to` são convertidos para UTC e comparados com a data do caixa (uma data sem fuso). Com `-03:00` o pedido
  do dia 05 traz o dia 06. Use sempre datas **sem fuso**: `AAAA-MM-DDT00:00:00` até `AAAA-MM-DDT23:59:59`.
- **`include`** aceita: `items`, `payments`, `fiscal`, `delivery`, `customer`, `cancellations`. Com `delivery` (sem
  `customer`) o campo do cliente vem nulo e o código de marketplace vem junto.
- O caixa da noite fecha depois da meia-noite (ex.: 00:03 do dia seguinte): o total de um dia só está completo depois disso.
- Há descontos de consumo de funcionário (ex.: "30% FUNCIONARIOS"): para o painel, separar do desconto comercial.
- A API é lenta: ~1,4 s numa consulta mínima e 1,6 a 2,7 s em vendas. Cargas grandes devem ser feitas em pedaços
  (uma loja por dia, por vez).
- Cada venda traz dados de cliente (nome, telefone, endereço). O app descarta tudo isso na tradução
  (`src/lib/integracoes/xmenu.ts`) e não guarda nada.

## Financeiro e pessoas (só cadastros)
- Família `financial/`: `payment-methods`, `accounts`, `cost-centers`, `chart-of-accounts`, `discounts`, `discount-subgroups`,
  `consumption-types`, `consumption-tariffs` (permissão `FinancialRead`). Família `people/`: `users`, `customers`, `suppliers`,
  `accountants`, `roles` (permissão `CatalogRead`). Os caminhos `financial/` e `people/` seguem o padrão de `catalog/` e
  `operations/`; a confirmação vem do botão "Testar conexão" em Vendas, que testa cada um com o token de cada loja.
- Aceitam `limit`, `offset`, `updatedFrom` (só o que mudou desde a data) e `includeDeleted`.
- Plano de contas (lido em 03/12/2026 pela conexão do dono, 1 registro): `planId`, `name`, `level`, `parentId`, `planType`,
  `deleted`, `updatedAt`.
- **Não há contas a pagar, contas a receber, conciliação nem DRE na API**, e nada de escrita. Isso só existe no portal
  (ver `docs/conector-xmenu/`).

## Ocorrências
- **17/11/2026 a 02/12/2026:** o Xmenu recusou os tokens das 4 lojas (401) e a sincronização falhou em todas as rodadas.
  Voltou em 02/12. O buraco de 17/11 a 29/11 no painel foi preenchido em 03/12 pela rota de sincronização com período.
  A rotina automática só regrava os 3 últimos dias: depois de uma queda longa, o período perdido precisa ser buscado de novo.
