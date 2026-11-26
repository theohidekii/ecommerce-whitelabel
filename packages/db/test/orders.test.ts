import type { CheckoutData } from "@skale/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dashboardCounts } from "../src/admin";
import { addToCart, applyCoupon, checkoutBasis, getCart } from "../src/cart";
import { createDb, type Db } from "../src/client";
import {
  applyGatewayPayment,
  cancelOrder,
  getOrderByToken,
  placeOrder as placeWithBasis,
  recordWebhookEvent,
  reopenOrder,
  startPayment,
  updateWebhookEvent,
  type GatewayUpdate,
} from "../src/orders";
import { listStock, receiveStock } from "../src/stock";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

let db: TestDatabase;
let client: Db;

beforeAll(async () => {
  db = await createTestDatabase();
  client = createDb(db.url);
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

const pricing = { pixDiscountBps: 1000, cardSurchargeBps: 0 };
const quote = { id: "table:economico", name: "Econômico", description: "5 dias", cents: 1500 };

const data = (over: Partial<CheckoutData> = {}, email = "cliente@example.test"): CheckoutData => ({
  customer: { name: "Cliente Teste", email, phone: "11988887777", cpf: "52998224725" },
  address: { zipCode: "01001000", street: "Rua", number: "1", district: "B", city: "C", state: "SP", country: "BR" },
  shippingId: quote.id,
  paymentMethod: "pix",
  ...over,
});

let sequence = 0;

/** Fecha como a loja faz: com o resumo do carrinho cotado e, aqui, sem limite por visitante. */
async function placeOrder(db: Db, token: string | null, input: Omit<Parameters<typeof placeWithBasis>[2], "quotedBasis">) {
  const view = await getCart(db, token, { pricing });
  return placeWithBasis(db, token, {
    ...input,
    quotedBasis: view ? checkoutBasis(view.items, view.totals.couponDiscountCents) : "",
    holdLimits: { openOrders: 1000, dailyCheckouts: 1000, openCents: null },
  });
}

/** Produto novo (R$ 100,00 por unidade) com o estoque pedido. */
async function product(stock: number) {
  const sku = `ORD-${++sequence}`;
  const { id } = await one<{ id: string }>(
    db.pool,
    `WITH p AS (
       INSERT INTO products (category_id, name, slug, price_cents, unit_symbol, unit_scale, min_quantity,
         quantity_step, single_lot, weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit)
       SELECT min(id), $1, lower($1), 10000, 'un', 1, 1, 1, false, 1, 1, 1, 1 FROM categories RETURNING id)
     INSERT INTO product_variants (product_id, sku) SELECT id, $1 FROM p RETURNING id`,
    [sku],
  );
  await receiveStock(client, { sku, quantity: stock });
  return { sku, variantId: Number(id) };
}

async function order(options: { stock?: number; quantity?: number; coupon?: string; email?: string } = {}) {
  const item = await product(options.stock ?? 10);
  const { token } = await addToCart(client, null, item.variantId, options.quantity ?? 2);
  if (options.coupon) await applyCoupon(client, token, options.coupon);
  const placed = await placeOrder(client, token, {
    data: data({}, options.email),
    quote,
    pricing,
    reservationTtlMinutes: 30,
  });
  return { ...item, token, ...placed };
}

const gateway = (orderId: number, over: Partial<GatewayUpdate> = {}): GatewayUpdate => ({
  id: String(1000 + orderId),
  status: "approved",
  statusDetail: "accredited",
  amountCents: 19500,
  externalReference: String(orderId),
  method: "pix",
  installments: 1,
  ...over,
});

const stockOf = async (sku: string) => (await listStock(client, sku)).map((l) => [l.balance, l.reserved]);
const statusOf = async (token: string) => (await getOrderByToken(client, token))?.status;
const alerts = async (orderId: number) =>
  (
    await db.pool.query<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_type = 'order' AND entity_id = $1 ORDER BY id",
      [String(orderId)],
    )
  ).rows.map((r) => r.action);

describe("fechar o pedido", () => {
  it("grava preços calculados no servidor, reserva o estoque e tira do carrinho", async () => {
    const placed = await order();
    const saved = await getOrderByToken(client, placed.token);
    expect(saved).toMatchObject({
      status: "pending",
      subtotalCents: 20000,
      pixDiscountCents: 2000,
      shippingCents: 1500,
      totalCents: 19500,
      customerEmail: "cliente@example.test",
      shippingMethod: "Econômico",
    });
    expect(placed.totalCents).toBe(19500);
    expect(await stockOf(placed.sku)).toEqual([[10, 2]]);
    expect(await getCart(client, placed.token, { pricing })).toBeNull();
  });

  it("não fecha duas vezes o mesmo carrinho", async () => {
    const item = await product(10);
    const { token } = await addToCart(client, null, item.variantId, 1);
    const input = { data: data(), quote, pricing, reservationTtlMinutes: 30 };
    const results = await Promise.allSettled([placeOrder(client, token, input), placeOrder(client, token, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(item.sku)).toEqual([[10, 1]]);
  });

  it("sem estoque, o carrinho continua como estava", async () => {
    const item = await product(1);
    const { token } = await addToCart(client, null, item.variantId, 1);
    await db.pool.query(
      "INSERT INTO stock_ledger (stock_unit_id, entry_type, quantity) SELECT id, 'loss', -1 FROM stock_units WHERE variant_id = $1",
      [item.variantId],
    );
    await expect(
      placeOrder(client, token, { data: data(), quote, pricing, reservationTtlMinutes: 30 }),
    ).rejects.toMatchObject({ code: "insufficient" });
    expect(await getCart(client, token, { pricing })).not.toBeNull();
  });

  it("recusa carrinho vazio ou inexistente", async () => {
    const input = { data: data(), quote, pricing, reservationTtlMinutes: 30 };
    await expect(placeOrder(client, null, input)).rejects.toMatchObject({ code: "not_found" });
  });

  it("recusa um cupom que deixou de valer, em vez de cobrar sem ele", async () => {
    const item = await product(10);
    const { token } = await addToCart(client, null, item.variantId, 2);
    await applyCoupon(client, token, "BEMVINDO10");
    await db.pool.query("UPDATE coupons SET active = false");
    await expect(
      placeOrder(client, token, { data: data(), quote, pricing, reservationTtlMinutes: 30 }),
    ).rejects.toMatchObject({ code: "coupon" });
    await db.pool.query("UPDATE coupons SET active = true");
  });
});

describe("pagamento", () => {
  it("reaproveita a mesma chave de idempotência enquanto não há resposta do gateway", async () => {
    const placed = await order();
    const [a, b] = [await startPayment(client, placed.token, "pix"), await startPayment(client, placed.token, "pix")];
    expect(b.idempotencyKey).toBe(a.idempotencyKey);
    expect(a.amountCents).toBe(19500);
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "rejected" }));
    const retry = await startPayment(client, placed.token, "pix");
    expect(retry.idempotencyKey).not.toBe(a.idempotencyKey);
  });

  it("não cobra um valor ou forma diferentes dos do pedido", async () => {
    const placed = await order();
    await expect(startPayment(client, placed.token, "card")).rejects.toMatchObject({ code: "method_mismatch" });
    await expect(startPayment(client, "nao-existe", "pix")).rejects.toMatchObject({ code: "not_found" });
  });

  it("aprovado: marca pago, baixa o estoque e conta o cupom uma única vez", async () => {
    const placed = await order({ coupon: "BEMVINDO10", email: "cupom@example.test" });
    await startPayment(client, placed.token, "pix");
    const before = await one<{ usage_count: number }>(db.pool, "SELECT usage_count FROM coupons");
    const update = gateway(placed.orderId, { amountCents: placed.totalCents });

    const results = await Promise.all([1, 2, 3].map(() => applyGatewayPayment(client, update)));
    expect(results.filter((r) => r.change?.to === "paid")).toHaveLength(1);
    expect(await statusOf(placed.token)).toBe("paid");
    expect(await stockOf(placed.sku)).toEqual([[8, 0]]);
    expect(await one(db.pool, "SELECT usage_count FROM coupons")).toEqual({ usage_count: before.usage_count + 1 });
    expect((await getOrderByToken(client, placed.token))?.payments).toMatchObject([
      { status: "paid", providerPaymentId: update.id },
    ]);

    // O mesmo cliente não usa o cupom de novo.
    await expect(order({ coupon: "BEMVINDO10", email: "cupom@example.test" })).rejects.toMatchObject({
      code: "coupon_used",
    });
  });

  it("recusado: o pedido continua aberto para tentar de novo", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "rejected" }));
    expect(await statusOf(placed.token)).toBe("pending");
    expect(await stockOf(placed.sku)).toEqual([[10, 2]]);
  });

  it("em análise e depois aprovado", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "in_process" }));
    expect(await statusOf(placed.token)).toBe("processing");
    await applyGatewayPayment(client, gateway(placed.orderId));
    expect(await statusOf(placed.token)).toBe("paid");
  });

  it("um aviso atrasado não regride um pedido pago", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId));
    for (const status of ["pending", "in_process", "rejected"]) {
      await applyGatewayPayment(client, gateway(placed.orderId, { status }));
    }
    expect(await statusOf(placed.token)).toBe("paid");
    expect((await getOrderByToken(client, placed.token))?.payments).toMatchObject([{ status: "paid" }]);
  });

  it("valor diferente do pedido não marca como pago e fica registrado", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId, { amountCents: 100 }));
    expect(await statusOf(placed.token)).toBe("pending");
    expect(await alerts(placed.orderId)).toContain("payment_amount_mismatch");
  });

  it("pago depois de cancelado: não volta o pedido, registra para atendimento", async () => {
    const placed = await order();
    await cancelOrder(client, placed.orderId, "Desistiu", null);
    await applyGatewayPayment(client, gateway(placed.orderId));
    expect(await statusOf(placed.token)).toBe("canceled");
    expect(await stockOf(placed.sku)).toEqual([[10, 0]]);
    expect(await alerts(placed.orderId)).toContain("payment_needs_attention");
  });

  it("pago sem estoque (reserva vencida): fica pago e registra a falta", async () => {
    const placed = await order({ stock: 2 });
    await db.pool.query("UPDATE reservations SET expires_at = clock_timestamp() - interval '1s' WHERE status = 'active'");
    await db.pool.query(
      "INSERT INTO stock_ledger (stock_unit_id, entry_type, quantity) SELECT u.id, 'loss', -2 FROM stock_units u JOIN product_variants v ON v.id = u.variant_id WHERE v.sku = $1",
      [placed.sku],
    );
    await applyGatewayPayment(client, gateway(placed.orderId));
    expect(await statusOf(placed.token)).toBe("paid");
    expect(await alerts(placed.orderId)).toContain("paid_without_stock");
  });

  it("estorno antes do envio cancela e devolve o estoque", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId));
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "refunded" }));
    expect(await statusOf(placed.token)).toBe("canceled");
    expect(await stockOf(placed.sku)).toEqual([[10, 0]]);
  });

  it("ignora pagamento sem pedido correspondente", async () => {
    for (const externalReference of [null, "abc", "999999"]) {
      expect(await applyGatewayPayment(client, gateway(1, { externalReference }))).toEqual({
        orderId: null,
        change: null,
      });
    }
  });
});

describe("reabrir e cancelar", () => {
  it("volta a ser carrinho e libera o estoque", async () => {
    const placed = await order();
    await reopenOrder(client, placed.token);
    expect(await statusOf(placed.token)).toBe("cart");
    expect(await stockOf(placed.sku)).toEqual([[10, 0]]);
    expect((await getCart(client, placed.token, { pricing }))?.items).toHaveLength(1);
  });

  it("não reabre pedido pago", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId));
    await expect(reopenOrder(client, placed.token)).rejects.toMatchObject({ code: "invalid_status" });
  });

  it("cancela devolvendo o estoque e registrando quem fez", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId));
    await cancelOrder(client, placed.orderId, "Pedido do cliente", null);
    expect(await stockOf(placed.sku)).toEqual([[10, 0]]);
    await expect(cancelOrder(client, placed.orderId, "de novo", null)).rejects.toMatchObject({
      code: "invalid_status",
    });
  });
});

describe("webhooks (idempotência)", () => {
  it("processa um evento uma vez e permite repetir o que falhou", async () => {
    const event = { provider: "mercado_pago", eventKey: "k-1", topic: "payment", resourceId: "1", requestId: "r" };
    const first = await recordWebhookEvent(client, { ...event, payload: {} });
    expect(first.shouldProcess).toBe(true);
    await updateWebhookEvent(client, first.id, "failed", "fora do ar");
    const retry = await recordWebhookEvent(client, { ...event, payload: {} });
    expect(retry).toMatchObject({ id: first.id, shouldProcess: true });
    await updateWebhookEvent(client, first.id, "processed");
    expect((await recordWebhookEvent(client, { ...event, payload: {} })).shouldProcess).toBe(false);
  });
});

describe("estorno de uma cobrança que não quitou o pedido", () => {
  const second = (orderId: number, over: Partial<GatewayUpdate> = {}) =>
    gateway(orderId, { id: `outra-${orderId}`, ...over });

  it("não cancela um pedido pago por outra cobrança", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId));
    await applyGatewayPayment(client, second(placed.orderId));
    await applyGatewayPayment(client, second(placed.orderId, { status: "refunded" }));
    expect(await statusOf(placed.token)).toBe("paid");
    expect(await stockOf(placed.sku)).toEqual([[8, 0]]);
    expect(await alerts(placed.orderId)).toContain("payment_refunded");
  });

  it("não cancela um pedido que ainda aguarda pagamento", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId, { amountCents: 100 }));
    await applyGatewayPayment(client, gateway(placed.orderId, { amountCents: 100, status: "refunded" }));
    expect(await statusOf(placed.token)).toBe("pending");
    expect(await stockOf(placed.sku)).toEqual([[10, 2]]);
  });

  it("pedido em análise cuja única cobrança foi estornada volta a aguardar", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "in_process" }));
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "refunded" }));
    expect(await statusOf(placed.token)).toBe("pending");
  });

  it("recusa de uma cobrança não tira da análise se outra continua analisando", async () => {
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "in_process" }));
    await applyGatewayPayment(client, second(placed.orderId, { status: "rejected" }));
    expect(await statusOf(placed.token)).toBe("processing");
  });

  it("o painel conta o estorno entre os pedidos que pedem atenção", async () => {
    const before = (await dashboardCounts(client)).attention;
    const placed = await order();
    await applyGatewayPayment(client, gateway(placed.orderId));
    await applyGatewayPayment(client, gateway(placed.orderId, { status: "refunded" }));
    expect((await dashboardCounts(client)).attention).toBe(before + 1);
  });
});

describe("avisos ao fechar de novo", () => {
  it("marca o segundo fechamento do mesmo pedido como repetido", async () => {
    const changes: { to: string; repeated?: boolean | undefined }[] = [];
    const hooks = { onStatusChange: async (_tx: unknown, change: (typeof changes)[number]) => void changes.push(change) };
    const item = await product(10);
    const { token } = await addToCart(client, null, item.variantId, 1);
    const close = async () => {
      const view = (await getCart(client, token, { pricing }))!;
      await placeWithBasis(
        client,
        token,
        {
          data: data({}, "repete@example.test"),
          quote,
          pricing,
          reservationTtlMinutes: 30,
          quotedBasis: checkoutBasis(view.items, view.totals.couponDiscountCents),
        },
        hooks,
      );
    };
    await close();
    await reopenOrder(client, token);
    await close();
    expect(changes.map((c) => c.repeated)).toEqual([false, true]);
  });
});

describe("medição de audiência", () => {
  it("guarda o identificador do visitante só quando ele é informado", async () => {
    const item = await product(10);
    const { token } = await addToCart(client, null, item.variantId, 1);
    const input = { data: data({}, "medida@example.test"), quote, pricing, reservationTtlMinutes: 30 };
    await placeOrder(client, token, { ...input, analyticsClientId: "1.2" });
    expect((await getOrderByToken(client, token))?.analyticsClientId).toBe("1.2");
    await reopenOrder(client, token);
    await placeOrder(client, token, input);
    expect((await getOrderByToken(client, token))?.analyticsClientId).toBeNull();
  });
});
