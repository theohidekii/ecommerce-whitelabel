import type { CheckoutData } from "@skale/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addToCart, applyCoupon, checkoutBasis, getCart, setCartQuantity } from "../src/cart";
import { createDb, type Db } from "../src/client";
import { applyGatewayPayment, getOrderByToken, placeOrder, reopenOrder, startPayment } from "../src/orders";
import { receiveStock } from "../src/stock";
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
beforeEach(async () => {
  await db.pool.query("UPDATE orders SET status = 'canceled' WHERE status IN ('pending', 'processing')");
  await db.pool.query("UPDATE reservations SET status = 'released' WHERE status = 'active'");
});

const pricing = { pixDiscountBps: 0, cardSurchargeBps: 0 };
const quote = { id: "table:economico", name: "Econômico", description: "5 dias", cents: 1500 };
const open = { openOrders: 100, dailyCheckouts: 1000, openCents: null };

const data = (email: string): CheckoutData => ({
  customer: { name: "Cliente Teste", email, phone: "11988887777", cpf: "52998224725" },
  address: { zipCode: "01001000", street: "Rua", number: "1", district: "B", city: "C", state: "SP", country: "BR" },
  shippingId: quote.id,
  paymentMethod: "pix",
});

let sequence = 0;
const nextEmail = () => `limite${++sequence}@example.test`;

/** Carrinho com um produto novo de R$ 100,00 por unidade. */
async function cart(quantity = 1, coupon?: string) {
  const sku = `LIM-${++sequence}`;
  const { id } = await one<{ id: string }>(
    db.pool,
    `WITH p AS (
       INSERT INTO products (category_id, name, slug, price_cents, unit_symbol, unit_scale, min_quantity,
         quantity_step, single_lot, weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit)
       SELECT min(id), $1, lower($1), 10000, 'un', 1, 1, 1, false, 1, 1, 1, 1 FROM categories RETURNING id)
     INSERT INTO product_variants (product_id, sku) SELECT id, $1 FROM p RETURNING id`,
    [sku],
  );
  await receiveStock(client, { sku, quantity: 100 });
  const { token } = await addToCart(client, null, Number(id), quantity);
  if (coupon) await applyCoupon(client, token, coupon);
  return token;
}

async function basisOf(token: string) {
  const view = (await getCart(client, token, { pricing }))!;
  return checkoutBasis(view.items, view.totals.couponDiscountCents);
}

async function place(
  token: string,
  options: { email?: string; client?: string; holdLimits?: Parameters<typeof placeOrder>[2]["holdLimits"] } = {},
) {
  return placeOrder(client, token, {
    data: data(options.email ?? nextEmail()),
    quote,
    pricing,
    reservationTtlMinutes: 30,
    quotedBasis: await basisOf(token),
    client: options.client ?? null,
    holdLimits: options.holdLimits ?? open,
  });
}

const expireReservations = () =>
  db.pool.query("UPDATE reservations SET expires_at = clock_timestamp() - interval '1s' WHERE status = 'active'");

describe("frete cotado sobre o carrinho que vira pedido", () => {
  it("recusa o fechamento se o carrinho mudou depois da cotação", async () => {
    const token = await cart(5);
    const quotedBasis = await basisOf(token);
    const item = (await getCart(client, token, { pricing }))!.items[0]!;
    await setCartQuantity(client, token, item.id, 1);

    await expect(
      placeOrder(client, token, { data: data(nextEmail()), quote, pricing, reservationTtlMinutes: 30, quotedBasis }),
    ).rejects.toMatchObject({ code: "changed" });
    expect((await getCart(client, token, { pricing }))?.items).toHaveLength(1);
  });
});

describe("limite do cupom com pedidos abertos", () => {
  async function coupon(limit: number | null) {
    const code = `UNICO${++sequence}`;
    await db.pool.query("INSERT INTO coupons (code, type, percent_bps, usage_limit) VALUES ($1, 'percent', 1000, $2)", [
      code,
      limit,
    ]);
    return code;
  }

  it("um pedido aberto já ocupa o uso", async () => {
    const code = await coupon(1);
    const [first, second] = [await cart(1, code), await cart(1, code)];
    await place(first);
    await expect(place(second)).rejects.toMatchObject({ code: "coupon" });
  });

  it("fechamentos simultâneos não passam do limite", async () => {
    const code = await coupon(1);
    const tokens = [await cart(1, code), await cart(1, code), await cart(1, code)];
    const results = await Promise.allSettled(tokens.map((token) => place(token)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("o mesmo e-mail não abre dois pedidos com o mesmo cupom", async () => {
    const code = await coupon(null);
    const email = nextEmail();
    await place(await cart(1, code), { email });
    await expect(place(await cart(1, code), { email: email.toUpperCase() })).rejects.toMatchObject({
      code: "coupon_used",
    });
  });

  it("reserva vencida libera o uso, e quem perdeu a vez não é cobrado", async () => {
    const code = await coupon(1);
    const [first, second] = [await cart(1, code), await cart(1, code)];
    await place(first);
    await expireReservations();
    await place(second);
    await expect(startPayment(client, first, "pix")).rejects.toMatchObject({ code: "coupon" });
    await expect(startPayment(client, second, "pix")).resolves.toMatchObject({ amountCents: 10500 });
  });

  it("cobrança em aberto continua ocupando o uso depois da reserva", async () => {
    const code = await coupon(1);
    const [first, second] = [await cart(1, code), await cart(1, code)];
    await place(first);
    await startPayment(client, first, "pix");
    await expireReservations();
    await expect(place(second)).rejects.toMatchObject({ code: "coupon" });
  });

  it("cupom desativado depois do fechamento não é cobrado com desconto", async () => {
    const code = await coupon(5);
    const token = await cart(1, code);
    await place(token);
    await db.pool.query("UPDATE coupons SET active = false WHERE code = $1", [code]);
    await expect(startPayment(client, token, "pix")).rejects.toMatchObject({ code: "coupon" });
  });

  it("o uso já pago conta junto com os abertos", async () => {
    const code = await coupon(2);
    const first = await cart(1, code);
    const placed = await place(first);
    await applyGatewayPayment(client, {
      id: `pg-${placed.orderId}`,
      status: "approved",
      statusDetail: null,
      amountCents: placed.totalCents,
      externalReference: String(placed.orderId),
      method: "pix",
      installments: 1,
    });
    expect((await getOrderByToken(client, first))?.status).toBe("paid");
    await place(await cart(1, code));
    await expect(place(await cart(1, code))).rejects.toMatchObject({ code: "coupon" });
  });
});

describe("estoque preso por pedidos sem pagamento", () => {
  const limits = { openOrders: 2, dailyCheckouts: 1000, openCents: null };

  it("limita os pedidos abertos por e-mail", async () => {
    const email = nextEmail();
    await place(await cart(), { email, holdLimits: limits });
    await place(await cart(), { email, holdLimits: limits });
    await expect(place(await cart(), { email, holdLimits: limits })).rejects.toMatchObject({ code: "hold_limit" });
    await expireReservations();
    await expect(place(await cart(), { email, holdLimits: limits })).resolves.toBeTruthy();
  });

  it("limita os pedidos abertos por visitante, mesmo trocando o e-mail", async () => {
    const options = { client: "203.0.113.7", holdLimits: limits };
    await place(await cart(), options);
    await place(await cart(), options);
    await expect(place(await cart(), options)).rejects.toMatchObject({ code: "hold_limit" });
    await expect(place(await cart(), { client: "203.0.113.8", holdLimits: limits })).resolves.toBeTruthy();
  });

  it("fechamentos simultâneos não passam do limite", async () => {
    const options = { client: "203.0.113.9", holdLimits: limits };
    const tokens = [await cart(), await cart(), await cart(), await cart()];
    const results = await Promise.allSettled(tokens.map((token) => place(token, options)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("limita quantas vezes a reserva é refeita no dia", async () => {
    const options = { client: "203.0.113.10", holdLimits: { openOrders: 5, dailyCheckouts: 3, openCents: null } };
    const token = await cart();
    for (let i = 0; i < 3; i++) {
      await place(token, options);
      await reopenOrder(client, token);
    }
    await expect(place(token, options)).rejects.toMatchObject({ code: "hold_limit" });
  });

  it("limita o valor preso, quando a loja define um teto", async () => {
    const holdLimits = { openOrders: 10, dailyCheckouts: 100, openCents: 25000 };
    const email = nextEmail();
    await place(await cart(1), { email, holdLimits });
    await expect(place(await cart(2), { email, holdLimits })).rejects.toMatchObject({ code: "hold_limit" });
  });

  it("não grava e-mail nem endereço do visitante em claro no registro", async () => {
    await place(await cart(), { email: "privado@example.test", client: "203.0.113.11" });
    const row = await one<{ data: string }>(
      db.pool,
      "SELECT data::text AS data FROM audit_log WHERE action = 'order_placed' ORDER BY id DESC LIMIT 1",
    );
    expect(row.data).not.toContain("privado");
    expect(row.data).not.toContain("203.0.113.11");
  });
});
