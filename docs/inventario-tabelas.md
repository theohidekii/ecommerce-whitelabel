# Inventário das tabelas (Dia 1)

Referência: `github.com/felipe-daige/jfxtech`, commit `41f8e166576ee3e105aeefd714cdbe2eb9e60834`
(2026-06-17, "snapshot final JFXTech antes da migração para jusdock").

O repositório tem 61 migrations e 33 tabelas (contando as 4 de afiliados, que uma migration
posterior apaga). Os nomes novos são em inglês, para padronizar com o código TypeScript.

## Tabelas do jfxtech

| # | jfxtech | Decisão | Novo nome | O que muda |
|---|---|---|---|---|
| 1 | `users` | Manter | `users` | `admin` + `admin_permissions` viram `role` + `permissions`. Entram `failed_login_attempts` e `locked_until`. Sai `coupon_portal_enabled`. |
| 2 | `password_reset_tokens` | Manter | `password_reset_tokens` | Por `user_id`, token só em hash, com `expires_at`. |
| 3 | `sessions` | Manter | `sessions` | Token só em hash e `expires_at`. Sai o `payload` do Laravel. |
| 4 | `cache` | Remover | | Fora do escopo. |
| 5 | `cache_locks` | Remover | | Fora do escopo. |
| 6 | `jobs` | **Adaptar** | schema `pgboss` | A seção 5.7 define pg-boss, que tem as próprias tabelas. Ver "Desvios do guia". |
| 7 | `job_batches` | Remover | | Fora do escopo. |
| 8 | `failed_jobs` | **Adaptar** | schema `pgboss` | O pg-boss guarda as falhas (estado `failed` e fila de mortos). |
| 9 | `enderecos` | Manter | `addresses` | CEP com 8 dígitos. |
| 10 | `categorias` | Manter | `categories` | Entra `position`. |
| 11 | `produtos` | **Adaptar** | `products` | Preço em centavos por unidade de venda. Saem `estoque`, `estoque_compartilhado`, `custo_compra`, `frete_compra`, `desconto_percentual`, `em_promocao` (promoção = há preço "de") e `em_breve`/`exclusivo` (já eram `tags`). Entram unidade de venda (símbolo, escala, mínimo, passo, lote único), peso e pacote por unidade. |
| 12 | `produto_imagens` | Manter | `product_images` | `caminho` vira `storage_key` (R2). Uma capa por produto, garantida pelo banco. |
| 13 | `produto_opcao_grupos` | Manter | `product_option_groups` | |
| 14 | `produto_opcao_valores` | Manter | `product_option_values` | |
| 15 | `produto_variantes` | **Adaptar** | `product_variants` | Sai `estoque`. Preço opcional (herda do produto). Entra `sku`. Todo produto tem ao menos uma variante. |
| 16 | `produto_variante_imagens` | Manter | `product_variant_images` | O banco garante que variante e imagem são do mesmo produto. |
| 17 | `pedidos` | Manter/adaptar | `orders` | Mantém convidado, frete e rastreio. Valores separados em centavos, com total conferido pelo banco. Cópia do endereço no pedido. Saem `frete_custo_real` e `nota_fiscal_imagem_path`. |
| 18 | `itens_pedido` | **Adaptar** | `order_items` | `quantidade` passa a ser em unidades de estoque; guarda o preço e a escala; total calculado pelo banco. Saem custo declarado e status de preparação (fluxo de compra em fornecedor). |
| 19 | `pagamentos` | Manter | `payments` | Entram `idempotency_key`, status `refunded` e unicidade do id no gateway. |
| 20 | `favoritos` | Manter | `favorites` | |
| 21 | `cupons` | Manter | `coupons` | `valor` vira `percent_bps` ou `amount_cents`. Saem parceiro (`user_id`) e comissão. Mantém restrição por cliente. |
| 22 | `cupom_usos` | Manter | `coupon_redemptions` | Sai o vínculo com pagamento de comissão. |
| 23 | `configuracoes` | Manter | `store_settings` | Chave/valor em JSON. |
| 24 | `fornecedores` | Remover | | Reavaliar só se o cliente pedir margem/lucro. |
| 25 | `produto_fornecedor_ofertas` | Remover | | Idem. |
| 26 | `custos_operacionais` | Remover | | Idem. |
| 27 | `cupom_pagamentos` | Remover | | Portal de parceiros não é portado. |
| 28 | `sorteios` | Remover | | Fora do escopo. |
| 29 | `sorteio_participantes` | Remover | | Fora do escopo. |
| 30 | `affiliates` | Remover | | Já apagada no próprio repo. |
| 31 | `affiliate_referrals` | Remover | | Idem. |
| 32 | `affiliate_commissions` | Remover | | Idem. |
| 33 | `affiliate_settings` | Remover | | Idem. |

## Tabelas criadas

| Tabela | Para quê |
|---|---|
| `stock_units` | Lotes físicos (remessa, caixa, rolo), com `lot_code` opcional. |
| `stock_ledger` | Movimentos de `quantity`, somente inclusão. O saldo é a soma. |
| `reservations` | Reserva de estoque com expiração. |
| `webhook_events` | Idempotência de webhooks. |
| `audit_log` | Trilha de ações, somente inclusão. |
| `credentials` | Segredos de integração cifrados. |
| `login_attempts` | Erros de login por conta e endereço de origem. |

Resultado: **25 tabelas** em `public` (18 portadas + 7 novas), 2 visões
(`stock_unit_availability`, `variant_availability`), o schema `pgboss` e a tabela de controle
`drizzle.__drizzle_migrations`.

## Desvios do guia

1. **`jobs` e `failed_jobs`** estavam em "Manter", mas o guia também define pg-boss (5.7).
   Manter as tabelas do Laravel criaria duas filas, uma delas sem uso. O `schema.sql` já
   inclui o schema do pg-boss (versão da biblioteca fixada em `12.40.0`).
2. **Tema** fica em `store_settings` (opção prevista na seção 4), sem tabela `stores`: há um banco por cliente.
3. **`stock_ledger`** tem `updated_at` (regra "em todas"), mas nunca é atualizado.

## Regras encontradas no PHP (atenção nos próximos dias)

| Achado | Onde | Quando tratar |
|---|---|---|
| O estoque **nunca é baixado** no checkout nem no webhook; só limita a quantidade no carrinho (máx. 10). | `CheckoutOrderService` | Dia 5: regra nova (reserva + ledger). |
| O preço cadastrado é o preço **PIX**; no cartão há um **acréscimo** com a taxa global (o desconto PIX por produto aparece na vitrine, mas o total usa só o global). | `MercadoPagoCheckoutController`, `Produto::getPrecoCartaoAttribute` | Decidido: configurável por loja (ver abaixo). |
| Pagamento recusado **cancela o pedido**, mesmo que o cliente queira tentar de novo. | `mapOrderStatus` | Dia 8. |
| O webhook aplica qualquer status recebido: um evento atrasado pode regredir um pedido pago. | `persistPayment` | Dias 8–9: máquina de estados. |
| Cupom: um uso por cliente logado; o uso só é contado quando o pagamento é aprovado. | `CouponApplicationService`, `recordCouponUse` | Dia 6. |
| Convidado que paga ganha conta automática com senha temporária por e-mail. | `PedidoObserver`, `GuestToUserConversionService` | Dia 8. |
| Pedido que entra em `pendente` agenda aviso de carrinho abandonado em 30 min. | `PedidoObserver` | Dia 9: e-mail da própria loja (n8n removido). |
| Webhook com assinatura inválida em produção. | `docs/mercado-pago-webhook-backlog.md` | Dia 8: testar com pagamento real. |

## Unidade de venda

O guia previa estoque em centímetros. O modelo é genérico: cada produto tem símbolo e escala
(`stock.unit` define o padrão da loja) e todas as quantidades são inteiros na unidade de estoque.
Composição, gramatura e largura passaram para a ficha técnica livre (`specs`). Para vender como o
guia descreve, use escala 100, mínimo 50, passo 10 e lote único. Veja o README.

## Preço PIX x cartão

Por padrão não há desconto nem acréscimo. Cada loja liga o que quiser em `store_settings`:
`pricing.pix_discount_bps` e `pricing.card_surcharge_bps` (100 = 1%). O pedido guarda os dois
valores em `pix_discount_cents` e `card_surcharge_cents`. O cálculo está em `packages/core/src/pricing.ts`.

## Decisões em aberto

- **Dois cortes do mesmo produto no mesmo pedido** (ex.: 2 peças de 1 m): hoje há uma linha
  por variante no pedido, então viram um corte de 2 m. Confirmar com o cliente.

## O que o banco garante e o que fica com o código

Garantido pelo banco: ledger e auditoria imutáveis; saldo nunca negativo; reserva nunca maior
que o disponível, inclusive em compras simultâneas; venda não consome reserva de outro pedido;
a mesma reserva não é baixada duas vezes.

Fica em `packages/core`: escolher o lote, aplicar mínimo e passo, recalcular preços e
subtotais, reservar vários lotes em ordem de id (evita deadlock), chamar
`release_expired_reservations()` periodicamente e transições de status do pedido.
