import { addToCart, checkoutBasis, getCart } from "@skale/db/cart";
import { createDb, type Db } from "@skale/db/client";
import {
  applyGatewayPayment,
  cancelOrder,
  getOrderByToken,
  placeOrder,
  startPayment,
  type GatewayUpdate,
} from "@skale/db/orders";
import { listStock, receiveStock } from "@skale/db/stock";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, one, type TestDatabase } from "../../../packages/db/test/helpers";
import { closeOpenCharges, expireUnpaidOrders, type Gateway } from "../src/lib/charges";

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
});

const pricing = { pixDiscountBps: 0, cardSurchargeBps: 0 };
const rules = { afterHours: 24, chargeMinutes: 30 };
/** O relógio da regra, adiantado. */
const later = (hours: number) => new Date(Date.now() + hours * 3_600_000);
let sequence = 0;

/** Gateway de mentira: guarda o estado de cada cobrança. */
function gateway() {
  const charges = new Map<string, GatewayUpdate>();
  const canceled: string[] = [];
  let down = false;
  const find = (id: string) => {
    if (down) throw new Error("fora do ar");
    return charges.get(id)!;
  };
  const api: Gateway = {
    getPayment: async (id) => find(id),
    cancelPayment: async (id) => {
      const charge = find(id);
      if (charge.status === "approved") throw new Error("HTTP 400");
      canceled.push(id);
      const next = { ...charge, status: "cancelled" };
      charges.set(id, next);
      return next;
    },
  };
  return {
    api,
    charges,
    canceled,
    setDown: (value: boolean) => (down = value),
  };
}

async function order() {
  const sku = `EXP-${++sequence}`;
  const { id } = await one<{ id: string }>(
    db.pool,
    `WITH p AS (
       INSERT INTO products (category_id, name, slug, price_cents, unit_symbol, unit_scale, min_quantity,
         quantity_step, single_lot, weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit)
       SELECT min(id), $1, lower($1), 10000, 'un', 1, 1, 1, false, 1, 1, 1, 1 FROM categories RETURNING id)
     INSERT INTO product_variants (product_id, sku) SELECT id, $1 FROM p RETURNING id`,
    [sku],
  );
  await receiveStock(client, { sku, quantity: 5 });
  const { token } = await addToCart(client, null, Number(id), 1);
  const view = (await getCart(client, token, { pricing }))!;
  const placed = await placeOrder(client, token, {
    data: {
      customer: { name: "Cliente", email: `c${sequence}@example.test`, phone: "11988887777", cpf: "52998224725" },
      address: { zipCode: "01001000", street: "R", number: "1", district: "B", city: "C", state: "SP", country: "BR" },
      shippingId: "pickup",
      paymentMethod: "pix",
    },
    quote: { id: "pickup", name: "Retirada", description: "", cents: 0 },
    pricing,
    reservationTtlMinutes: 30,
    quotedBasis: checkoutBasis(view.items, 0),
  });
  return { sku, token, ...placed };
}

/** Pedido com uma cobrança aberta no gateway. */
async function charged(mp: ReturnType<typeof gateway>, status = "pending") {
  const placed = await order();
  await startPayment(client, placed.token, "pix");
  const charge: GatewayUpdate = {
    id: String(5000 + sequence),
    status: "pending",
    statusDetail: null,
    amountCents: placed.totalCents,
    externalReference: String(placed.orderId),
    method: "pix",
    installments: 1,
  };
  await applyGatewayPayment(client, charge);
  mp.charges.set(charge.id, { ...charge, status });
  return { ...placed, chargeId: charge.id };
}

const read = async (token: string) => (await getOrderByToken(client, token))!;
const expire = (mp: Gateway | null, hours: number, errors: unknown[] = []) =>
  expireUnpaidOrders(client, mp, { ...rules, now: later(hours) }, {}, (error) => errors.push(error));

describe("pedido sem pagamento", () => {
  it("é cancelado depois do prazo, devolvendo o estoque", async () => {
    const placed = await order();
    expect(await expire(null, 23)).toEqual([]);
    expect(await expire(null, 25)).toEqual([placed.orderId]);
    expect((await read(placed.token)).status).toBe("canceled");
    expect((await listStock(client, placed.sku)).map((l) => [l.balance, l.reserved])).toEqual([[5, 0]]);
    const { rows } = await db.pool.query(
      "SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'order_expired'",
      [String(placed.orderId)],
    );
    expect(rows).toHaveLength(1);
  });

  it("prazo zero desliga o cancelamento", async () => {
    await order();
    expect(await expireUnpaidOrders(client, null, { afterHours: 0, chargeMinutes: 30, now: later(999) })).toEqual([]);
  });

  it("espera a cobrança recém-criada vencer", async () => {
    const placed = await order();
    await startPayment(client, placed.token, "pix");
    expect(await expireUnpaidOrders(client, null, { afterHours: 1, chargeMinutes: 180, now: later(2) })).toEqual([]);
    expect((await read(placed.token)).status).toBe("pending");
  });

  it("não cancela quem pagou e o aviso não chegou", async () => {
    const mp = gateway();
    const placed = await charged(mp, "approved");
    expect(await expire(mp.api, 25)).toEqual([]);
    expect((await read(placed.token)).status).toBe("paid");
  });

  it("não cancela com pagamento em análise", async () => {
    const mp = gateway();
    const placed = await charged(mp, "in_process");
    expect(await expire(mp.api, 25)).toEqual([]);
    expect((await read(placed.token)).status).toBe("processing");
  });

  it("com o gateway fora do ar, espera e segue com os outros pedidos", async () => {
    const mp = gateway();
    const withCharge = await charged(mp);
    const without = await order();
    mp.setDown(true);
    const errors: unknown[] = [];
    expect(await expire(mp.api, 25, errors)).toEqual([without.orderId]);
    expect(errors).toHaveLength(1);
    expect((await read(withCharge.token)).status).toBe("pending");
    // Sem o gateway configurado, também não dá para saber se foi pago.
    expect(await expire(null, 25)).toEqual([]);
  });

  it("não cancela pedido que recebeu dinheiro com valor diferente", async () => {
    const placed = await order();
    await applyGatewayPayment(client, {
      id: "9999",
      status: "approved",
      statusDetail: null,
      amountCents: 1,
      externalReference: String(placed.orderId),
      method: "pix",
      installments: 1,
    });
    expect(await expire(null, 25)).toEqual([]);
  });
});

describe("cobranças de um pedido cancelado", () => {
  it("são canceladas no gateway, e repetir não faz nada", async () => {
    const mp = gateway();
    const placed = await charged(mp);
    await cancelOrder(client, placed.orderId, "Desistiu", null);
    await closeOpenCharges(client, mp.api, placed.orderId);
    await closeOpenCharges(client, mp.api, placed.orderId);
    expect(mp.canceled).toEqual([placed.chargeId]);
    expect((await read(placed.token)).payments).toMatchObject([{ status: "failed" }]);
  });

  it("paga antes do cancelamento: fica registrada para reembolso", async () => {
    const mp = gateway();
    const placed = await charged(mp, "approved");
    await cancelOrder(client, placed.orderId, "Desistiu", null);
    await closeOpenCharges(client, mp.api, placed.orderId);
    expect(mp.canceled).toEqual([]);
    expect((await read(placed.token)).status).toBe("canceled");
    const { rows } = await db.pool.query(
      "SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'payment_needs_attention'",
      [String(placed.orderId)],
    );
    expect(rows).toHaveLength(1);
  });

  it("falha do gateway é devolvida, para a fila tentar de novo", async () => {
    const mp = gateway();
    const placed = await charged(mp);
    await cancelOrder(client, placed.orderId, "Desistiu", null);
    mp.setDown(true);
    await expect(closeOpenCharges(client, mp.api, placed.orderId)).rejects.toThrow("fora do ar");
  });

  it("não mexe nas cobranças de um pedido que continua valendo", async () => {
    const mp = gateway();
    const placed = await charged(mp);
    await closeOpenCharges(client, mp.api, placed.orderId);
    expect(mp.canceled).toEqual([]);
  });
});
