import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyTracking,
  claimOrderLinks,
  createShipment,
  finishRefund,
  listOpenShipments,
  listProductReviews,
  moderateReview,
  requestReturn,
  reviewableItems,
  startRefund,
  submitReview,
  updateReturn,
} from "../src/aftersales";
import { createDb, type Db } from "../src/client";
import { getOrderById } from "../src/orders";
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

let sequence = 0;
/** Pedido direto no banco, com um item e um pagamento aprovado. */
async function order(status = "delivered", email = `pos${++sequence}@example.test`) {
  const { id, guest_token } = await one<{ id: string; guest_token: string }>(
    db.pool,
    `INSERT INTO orders (guest_token, status, customer_name, customer_email, subtotal_cents, total_cents, delivered_at)
     VALUES (gen_random_uuid(), $1::order_status, 'Maria da Silva', $2, 10000, 10000, CASE WHEN $1::text = 'delivered' THEN now() END)
     RETURNING id, guest_token`,
    [status, email],
  );
  const item = await one<{ product_id: string }>(
    db.pool,
    `INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price_cents, snapshot)
     SELECT $1, v.product_id, v.id, 100, 10000, '{"productName":"Tricoline","sku":"TRI-AZUL","options":{}}'::jsonb
     FROM product_variants v WHERE v.sku = 'TRI-AZUL' RETURNING product_id`,
    [id],
  );
  const payment = await one<{ id: string }>(
    db.pool,
    `INSERT INTO payments (order_id, method, status, amount_cents, idempotency_key, provider_payment_id)
     VALUES ($1, 'pix', 'paid', 10000, gen_random_uuid(), $2) RETURNING id`,
    [id, `77${id}`],
  );
  return { id: Number(id), token: guest_token, productId: Number(item.product_id), paymentId: Number(payment.id), email };
}

describe("avaliações", () => {
  it("só quem recebeu avalia, uma vez, e aparece depois de aprovada", async () => {
    const paid = await order("paid");
    expect(await reviewableItems(client, paid.token)).toEqual([]);
    await expect(submitReview(client, paid.token, { productId: paid.productId, rating: 5 })).rejects.toThrow();

    const done = await order();
    expect(await reviewableItems(client, done.token)).toMatchObject([{ productId: done.productId }]);
    await submitReview(client, done.token, { productId: done.productId, rating: 4, comment: "  Muito bom  " });
    expect(await reviewableItems(client, done.token)).toEqual([]);
    await expect(submitReview(client, done.token, { productId: done.productId, rating: 1 })).rejects.toThrow();
    expect((await listProductReviews(client, done.productId)).total).toBe(0);

    const { id } = await one<{ id: string }>(db.pool, "SELECT id FROM product_reviews WHERE order_id = $1", [done.id]);
    await moderateReview(client, Number(id), "approved", 1);
    expect(await listProductReviews(client, done.productId)).toMatchObject({
      total: 1,
      average: 4,
      reviews: [{ authorName: "Maria S.", rating: 4, comment: "Muito bom" }],
    });
  });

  it.each([0, 6, 2.5])("recusa a nota %s", async (rating) => {
    const done = await order();
    await expect(submitReview(client, done.token, { productId: done.productId, rating })).rejects.toThrow();
  });
});

describe("trocas e devoluções", () => {
  const reason = "Cor diferente da foto";

  it("um pedido aberto por vez, só depois do envio e dentro do prazo", async () => {
    const paid = await order("paid");
    await expect(requestReturn(client, paid.token, { kind: "return", reason })).rejects.toThrow();
    const done = await order();
    const results = await Promise.allSettled([1, 2, 3].map(() => requestReturn(client, done.token, { kind: "return", reason })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    const old = await order();
    await db.pool.query("UPDATE orders SET delivered_at = now() - interval '91 days' WHERE id = $1", [old.id]);
    await expect(requestReturn(client, old.token, { kind: "exchange", reason })).rejects.toThrow("prazo");
  });

  it("a loja avança na ordem certa, avisando na mesma transação", async () => {
    const done = await order();
    const id = await requestReturn(client, done.token, { kind: "exchange", reason });
    await expect(updateReturn(client, id, "finished", null, 1)).rejects.toThrow();
    await expect(
      updateReturn(client, id, "approved", "Envie pelos Correios", 1, async () => {
        throw new Error("fila fora");
      }),
    ).rejects.toThrow("fila fora");
    for (const status of ["approved", "received", "finished"] as const) await updateReturn(client, id, status, null, 1);
    // Encerrado, dá para abrir outro.
    await expect(requestReturn(client, done.token, { kind: "return", reason })).resolves.toBeGreaterThan(id);
  });
});

describe("reembolso", () => {
  it("nunca passa do valor pago, mesmo com cliques simultâneos", async () => {
    const paid = await order("paid");
    const start = (cents: number | null) => startRefund(client, paid.id, paid.paymentId, cents, 1);
    const results = await Promise.allSettled([start(6000), start(6000)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rest = await start(null);
    expect(rest).toMatchObject({ amountCents: 4000, full: false, providerPaymentId: `77${paid.id}` });
    await expect(start(1)).rejects.toThrow();
    // Recusado pelo gateway: o valor volta a ficar disponível.
    await finishRefund(client, rest.id, "failed");
    await expect(start(4000)).resolves.toMatchObject({ amountCents: 4000 });
  });

  it("o total de uma vez é marcado como integral, e não aceita pagamento de outro pedido", async () => {
    const [a, b] = [await order("paid"), await order("paid")];
    await expect(startRefund(client, a.id, b.paymentId, null, 1)).rejects.toThrow();
    await expect(startRefund(client, a.id, a.paymentId, 0, 1)).rejects.toThrow();
    expect(await startRefund(client, a.id, a.paymentId, null, 1)).toMatchObject({ amountCents: 10000, full: true });
  });
});

describe("envio acompanhado", () => {
  it("cria um envio por pedido e desfaz se a transportadora recusar", async () => {
    const paid = await order("paid");
    await expect(
      createShipment(client, paid.id, 2, async () => {
        throw new Error("recusado");
      }),
    ).rejects.toThrow("recusado");
    await createShipment(client, paid.id, 2, async () => "a".repeat(36));
    await expect(createShipment(client, paid.id, 2, async () => "b".repeat(36))).rejects.toThrow("já");
  });

  it("marca enviado e entregue conforme o rastreio", async () => {
    const paid = await order("paid");
    await createShipment(client, paid.id, 1, async () => `c${paid.id}`.padEnd(36, "0"));
    const shipment = (await listOpenShipments(client)).find((s) => s.orderId === paid.id)!;
    await applyTracking(client, shipment, { status: "released", tracking: null, posted: false, delivered: false, canceled: false });
    expect((await getOrderById(client, paid.id))?.status).toBe("paid");
    await applyTracking(client, shipment, { status: "posted", tracking: "BR123", posted: true, delivered: false, canceled: false });
    expect(await getOrderById(client, paid.id)).toMatchObject({ status: "shipped", trackingCode: "BR123" });
    await applyTracking(client, shipment, { status: "delivered", tracking: "BR123", posted: true, delivered: true, canceled: false });
    expect((await getOrderById(client, paid.id))?.status).toBe("delivered");
    expect((await listOpenShipments(client)).some((s) => s.orderId === paid.id)).toBe(false);
  });
});

describe("reenviar o link do pedido", () => {
  it("devolve os pedidos do e-mail, até três vezes por hora", async () => {
    const email = "perdido@example.test";
    const a = await order("paid", email);
    await order("cart", email);
    for (let i = 0; i < 3; i++) expect(await claimOrderLinks(client, " Perdido@Example.test ")).toMatchObject([{ id: a.id }]);
    expect(await claimOrderLinks(client, email)).toEqual([]);
    expect(await claimOrderLinks(client, "ninguem@example.test")).toEqual([]);
  });
});
