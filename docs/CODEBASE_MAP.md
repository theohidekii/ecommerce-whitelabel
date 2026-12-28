---
last_mapped: 2026-11-26T22:41:43Z
total_files: 166
total_tokens: 227320
---

# Mapa do código

> Gerado com o Cartographer em 26/11/2026. Descreve o código; o manual de instalação é o [README](../README.md).

## Visão geral

Loja white-label: o mesmo código, com **um banco e um deploy por cliente**. O que é do cliente vem de `store_settings` e das variáveis de ambiente. Os pacotes são consumidos como TypeScript fonte, sem build próprio.

```mermaid
graph TB
    Visitante --> App
    Equipe --> App
    subgraph App["apps/loja (Next.js): vitrine, painel, webhook, workers"]
    end
    App --> Core["@skale/core: regras puras (zod)"]
    App --> DB["@skale/db: consultas e transações"]
    App --> Int["@skale/integracoes: chamadas externas"]
    DB --> Core
    Int --> Core
    DB --> PG[("PostgreSQL 17 + pg-boss")]
    Int --> Ext["Mercado Pago, Melhor Envio, ViaCEP, R2, SMTP, Turnstile"]
```

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `apps/loja/src/app` | Páginas, server actions, `api/health`, `api/webhooks/mercado-pago`, painel `admin/` |
| `apps/loja/src/lib` | Cola do servidor: banco, cookies, pagamento, frete, webhook, fila, limite de tentativas |
| `apps/loja/scripts` | `admin`, `stock`, `configure-store`, `product-images`, `backup` |
| `packages/core/src` | Preço, cupom, estoque, frete, pedido, e-mails, permissões, textos legais, senhas |
| `packages/db` | `schema/`, `drizzle/` (migrations), `src/`, `schema.sql`, `initial-settings.sql`, `seed.sql` |
| `packages/integracoes/src` | Um arquivo por serviço externo; todos aceitam `send` injetável nos testes |
| `database/setup.sql` | Consulta única para criar o banco de um cliente (gerada) |
| `docs/` | Notas do que foi portado, inventário de tabelas, `loja.exemplo.json` |

## Módulos

### `packages/db/src`

| Arquivo | Papel |
|---|---|
| `cart.ts` | Carrinho de visitante por token; preço sempre do servidor; cupom |
| `orders.ts` | Fechar, cobrar, aplicar o gateway, reabrir, enviar, cancelar, webhooks |
| `stock.ts` | Entrada, ajuste, reserva, baixa, devolução, expiração |
| `auth.ts` | Usuários do painel, bloqueio por conta e endereço (`login_attempts`), sessões |
| `admin.ts` | Catálogo, cupons, pedidos e resumo do painel |
| `catalog.ts` | Vitrine e imagens |
| `queue.ts` | Avisos no pg-boss, gravados na transação da mudança de status |

Regras garantidas pelo banco (`drizzle/0001_rules.sql`): saldo nunca negativo, reserva não vendida duas vezes, `stock_ledger` e `audit_log` só aceitam inclusão, escala do produto travada depois do primeiro uso.

### `apps/loja`

| Rota | Quem acessa |
|---|---|
| `/`, `/produtos`, `/produto/[slug]`, `/carrinho`, `/checkout`, páginas legais | Visitante |
| `/pedido/[token]` | Quem tem o token do pedido (é o mesmo do cookie do carrinho) |
| `/entrar` | Equipe |
| `/conta/desejos` | Cliente; lista de desejos na tabela `favorites` (`db/src/catalog.ts`) |
| `/conta/*` | Cliente (cookie `account`); senha só por link de e-mail (`db/src/customers.ts`, fila `account.link`) |
| `/admin/*` | Cada página e action chama `requireUser(área)`; o layout não protege |
| `POST /api/webhooks/mercado-pago` | Mercado Pago, com assinatura HMAC |
| `GET /api/health` | Público |

Server actions públicas são limitadas por IP em memória (`lib/rate-limit.ts`). Turnstile vale para checkout e login, e fica desligado sem as duas chaves. `instrumentation.ts` inicia os workers e expira reservas a cada 60 s.

## Fluxos

```mermaid
sequenceDiagram
    participant V as Visitante
    participant A as App
    participant D as Banco
    participant MP as Mercado Pago
    V->>A: itens e cupom (cookie cart)
    V->>A: CEP
    A-->>V: opções de frete
    V->>A: fechar pedido (só o id da entrega)
    A->>A: cota o frete de novo
    A->>D: placeOrder: recalcula, confere cupom, reserva estoque
    A->>MP: cria a cobrança (chave de idempotência)
    MP->>A: webhook assinado
    A->>MP: consulta o pagamento
    A->>D: applyGatewayPayment: baixa estoque, muda status, enfileira e-mail
```

Estados do pedido: `cart → pending → processing/paid → shipped → delivered`; `canceled` só antes do envio; `pending` pode voltar a `cart` (reabrir). O carrinho é um pedido com status `cart`.

Ordem das travas: pedido primeiro, depois os lotes em ordem de id (`lockOrder` em `stock.ts`).

## Cookies e medição

`core/src/analytics.ts` (consentimento, páginas privadas, eventos), `components/cookie-consent.tsx`, `lib/tracking.ts` (carrega Google e Meta e desliga antes de endereços privados), `integracoes/src/ga4.ts` (compra paga pela fila `order.purchase`). **Nunca** medir `/pedido`, `/admin` ou `/entrar`.

## Vitrine e buscadores

`app/sitemap.ts`, `app/robots.ts`, `core/src/storefront.ts` (JSON-LD, WhatsApp, parcelas), `db/src/catalog.ts` (busca com `pg_trgm`, faixas), `app/api/busca`, `db/src/alerts.ts` (avise-me, enfileirado a cada minuto pelo `instrumentation.ts`), `app/admin/vitrine`.

## Pós-venda\n\n`db/src/aftersales.ts` (avaliações, trocas, reembolsos, envios, link do pedido), `lib/refunds.ts`, `lib/shipments.ts`, `integracoes/src/melhor-envio-envios.ts` (só põe no carrinho; não compra etiqueta).\n\n## Gestão

`db/src/reports.ts` (relatórios e exportação de pedidos), `db/src/import.ts` (planilha do catálogo), `core/src/csv.ts`, `core/src/totp.ts` e a parte de segundo fator em `db/src/auth.ts`.

## Transportadoras

`integracoes/src/melhor-envio.ts` (cotação e lista de serviços), `lib/carriers.ts` (cache), `app/admin/transportadoras` (grava `shipping.config.services`).

## Convenções

- Dinheiro em centavos inteiros, taxas em pontos-base, quantidades inteiras na unidade de estoque (`unit_scale`).
- Preço, desconto e frete são sempre recalculados no servidor.
- Interface, comentários e testes em português; identificadores em inglês.
- Conteúdo do banco é renderizado como texto, nunca como HTML.
- Erros de domínio (`CartError`, `StockError`, `OrderError`, `AuthError`, `AdminError`) viram mensagem na tela.
- Nada específico de cliente entra no repositório.

## Armadilhas

- `placeOrder` exige `quotedBasis` (resumo do carrinho cotado) e aplica `checkout.hold_limits`; os limites são contados pelos registros `order_placed` do `audit_log`.
- Ordem das travas no fechamento e no pagamento: pedido, cupom, lotes.
- Todo cancelamento enfileira `order.charges`, que fecha as cobranças abertas (`apps/loja/src/lib/charges.ts`); o reembolso é manual. `instrumentation.ts` cancela a cada minuto os pedidos vencidos.
- Sem SMTP, o job de e-mail conclui sem enviar e não tenta depois.
- Limite de tentativas e cache de configuração valem por processo (um processo por loja).
- `TRUSTED_PROXIES` errado faz o limite valer para o IP errado.
- Tabela nova com `updated_at` não ganha o gatilho sozinha: criar em migration custom.
- As views são redeclaradas em `cart.ts`, `catalog.ts`, `stock.ts` e `admin.ts`.
- Pacote novo exige `COPY` do `package.json` no `Dockerfile`.
- `setup.sql` não ativa RLS (cuidado em bancos que expõem `public` por API).
- `seed.sql` é só para testes.
- Há um PDF de contrato na raiz que o git não ignora.

## Onde mexer

| Quero mudar | Onde |
|---|---|
| Coluna ou tabela | `packages/db/schema/`, depois `pnpm db:generate` e `pnpm db:schema` |
| Configuração da loja | `core/src/store-config.ts`, `admin/configuracoes`, README, `docs/loja.exemplo.json` |
| Preço, desconto, cupom | `core/src/pricing.ts`; uso em `db/src/cart.ts` e `orders.ts` |
| Frete | `core/src/shipping.ts`, `apps/loja/src/lib/shipping.ts`, `integracoes/src/melhor-envio.ts` |
| Pagamento | `integracoes/src/mercado-pago.ts`, `apps/loja/src/lib/payments.ts` e `webhook.ts` |
| Campos do checkout | `core/src/orders.ts`, `apps/loja/src/app/checkout/` |
| E-mails | `core/src/notifications.ts`, `db/src/queue.ts`, `apps/loja/src/lib/jobs.ts` |
| Login e bloqueio | `db/src/auth.ts` |
| Tela nova no painel | pasta em `app/admin/` com `requireUser`, e `sections` em `admin/layout.tsx` |

## Testar e publicar

`pnpm test` (precisa de um Postgres descartável em `127.0.0.1:55999` ou `TEST_DATABASE_URL`), `pnpm typecheck`, `pnpm lint`, `pnpm build`, `docker build -t loja .`. Banco existente: `pnpm --filter @skale/db exec drizzle-kit migrate`.
