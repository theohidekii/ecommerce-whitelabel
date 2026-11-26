import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../src/client";
import {
  adjustStock,
  cancelOrderStock,
  confirmOrderSale,
  listStock,
  receiveStock,
  releaseExpiredReservations,
  releaseOrderReservations,
  reserveOrderStock,
  returnOrderStock,
  setStockUnitSellable,
  StockError,
} from "../src/stock";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

let db: TestDatabase;
let client: Db;

beforeAll(async () => {
  db = await createTestDatabase({ seed: false });
  client = createDb(db.url);
  await db.pool.query("INSERT INTO categories (name, slug) VALUES ('C', 'c')");
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

let sequence = 0;

/** Produto novo com uma variante; as regras vêm do que for informado. */
async function product(rules: { scale?: number; min?: number; step?: number; singleLot?: boolean } = {}) {
  const sku = `SKU-${++sequence}`;
  const { id, product_id } = await one<{ id: string; product_id: string }>(
    db.pool,
    `WITH p AS (
       INSERT INTO products (category_id, name, slug, price_cents, unit_scale, min_quantity, quantity_step, single_lot,
         weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit)
       SELECT id, $1, lower($1), 1000, $2, $3, $4, $5, 1, 1, 1, 1 FROM categories
       RETURNING id)
     INSERT INTO product_variants (product_id, sku) SELECT id, $1 FROM p RETURNING id, product_id`,
    [sku, rules.scale ?? 1, rules.min ?? 1, rules.step ?? 1, rules.singleLot ?? false],
  );
  return { sku, variantId: Number(id), productId: Number(product_id) };
}

async function order(...items: [{ variantId: number; productId: number }, number][]) {
  const { id } = await one<{ id: string }>(db.pool, "INSERT INTO orders (guest_token) VALUES (gen_random_uuid()) RETURNING id");
  for (const [item, quantity] of items) {
    await db.pool.query(
      `INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price_cents, snapshot)
       VALUES ($1, $2, $3, $4, 1000, '{}')`,
      [id, item.productId, item.variantId, quantity],
    );
  }
  return Number(id);
}

const receive = (sku: string, quantity: number) => receiveStock(client, { sku, quantity });

/** [saldo, reservado] de cada lote do SKU, em ordem de chegada. */
const balances = async (sku: string) => (await listStock(client, sku)).map((lot) => [lot.balance, lot.reserved]);

const reserve = (orderId: number) => reserveOrderStock(client, orderId, 30);

const failsWith = async (promise: Promise<unknown>, code: StockError["code"]) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(StockError);
  expect((error as StockError).code).toBe(code);
  return error as StockError;
};

const expireReservations = (orderId: number) =>
  db.pool.query(
    `UPDATE reservations SET expires_at = clock_timestamp() - interval '1 second'
     WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1) AND status = 'active'`,
    [orderId],
  );

describe("unidade do produto", () => {
  afterEach(async () => {
    await db.pool.query("DELETE FROM store_settings WHERE key = 'stock.unit'");
  });

  const insert = (slug: string, columns = "", values = "") =>
    one(
      db.pool,
      `INSERT INTO products (category_id, name, slug, price_cents, weight_grams_per_unit, package_length_cm,
         package_width_cm, package_height_mm_per_unit${columns})
       SELECT id, 'n', $1, 1, 1, 1, 1, 1${values} FROM categories
       RETURNING unit_symbol, unit_scale, min_quantity, quantity_step, single_lot`,
      [slug],
    );

  it("sem configuração, vende por unidade", async () => {
    expect(await insert("u1")).toEqual({
      unit_symbol: "un",
      unit_scale: 1,
      min_quantity: 1,
      quantity_step: 1,
      single_lot: false,
    });
  });

  it("herda a unidade configurada na loja", async () => {
    await db.pool.query(
      `INSERT INTO store_settings (key, value) VALUES ('stock.unit', '{"symbol":"m","scale":100,"min":50,"step":10,"singleLot":true}')`,
    );
    expect(await insert("u2")).toEqual({
      unit_symbol: "m",
      unit_scale: 100,
      min_quantity: 50,
      quantity_step: 10,
      single_lot: true,
    });
    // Produto em outra unidade não herda mínimo e passo que não fazem sentido para ele.
    expect(await insert("u3", ", unit_symbol, unit_scale", ", 'un', 1")).toEqual({
      unit_symbol: "un",
      unit_scale: 1,
      min_quantity: 1,
      quantity_step: 1,
      single_lot: false,
    });
  });

  it("não muda a escala de um produto que já tem estoque", async () => {
    const item = await product();
    const change = () => db.pool.query("UPDATE products SET unit_scale = 100 WHERE id = $1", [item.productId]);
    await change();
    await db.pool.query("UPDATE products SET unit_scale = 1 WHERE id = $1", [item.productId]);
    await receive(item.sku, 5);
    await expect(change()).rejects.toMatchObject({ constraint: "products_unit_scale_locked" });
  });

  it("calcula o total do item pela escala do produto", async () => {
    const [byUnit, byKilo] = [await product(), await product({ scale: 1000 })];
    const id = await order([byUnit, 3], [byKilo, 1250]);
    const { rows } = await db.pool.query("SELECT total_cents FROM order_items WHERE order_id = $1 ORDER BY id", [id]);
    expect(rows.map((r) => r.total_cents)).toEqual([3000, 1250]);
  });
});

describe("entrada e ajuste", () => {
  it("cria o lote com a entrada no histórico", async () => {
    const item = await product();
    const lot = await receiveStock(client, { sku: item.sku, quantity: 40, code: "L-A", lotCode: "F1" });
    expect(lot).toMatchObject({ code: "L-A" });
    expect(await listStock(client, item.sku)).toMatchObject([
      { code: "L-A", lotCode: "F1", balance: 40, reserved: 0, available: 40, unitSymbol: "un", unitScale: 1 },
    ]);
  });

  it("gera um código quando não é informado", async () => {
    const item = await product();
    const [a, b] = [await receive(item.sku, 1), await receive(item.sku, 1)];
    expect(a.code).toContain(item.sku);
    expect(a.code).not.toBe(b.code);
  });

  it("recusa SKU inexistente, quantidade inválida e código repetido", async () => {
    const item = await product();
    await failsWith(receive("NAO-EXISTE", 1), "not_found");
    await failsWith(receive(item.sku, 0), "invalid_quantity");
    await failsWith(receive(item.sku, 1.5), "invalid_quantity");
    await receiveStock(client, { sku: item.sku, quantity: 1, code: "REPETIDO" });
    await failsWith(receiveStock(client, { sku: item.sku, quantity: 1, code: "REPETIDO" }), "duplicate_code");
    expect(await listStock(client, item.sku)).toHaveLength(1);
  });

  it("registra perda e ajuste sem apagar o histórico", async () => {
    const item = await product();
    const { code } = await receive(item.sku, 10);
    await adjustStock(client, { code, quantity: -3, type: "loss", reason: "Avaria" });
    await adjustStock(client, { code, quantity: 1, type: "adjustment", reason: "Contagem" });
    expect(await balances(item.sku)).toEqual([[8, 0]]);
    await failsWith(adjustStock(client, { code, quantity: -9, type: "loss", reason: "x" }), "insufficient");
    await failsWith(adjustStock(client, { code, quantity: 2, type: "loss", reason: "x" }), "invalid_quantity");
    await failsWith(adjustStock(client, { code, quantity: 1, type: "adjustment", reason: " " }), "reason_required");
  });

  it("bloqueia e libera um lote para venda", async () => {
    const item = await product();
    const { code } = await receive(item.sku, 10);
    await setStockUnitSellable(client, code, false);
    await failsWith(reserve(await order([item, 1])), "insufficient");
    await setStockUnitSellable(client, code, true);
    await expect(reserve(await order([item, 1]))).resolves.toHaveLength(1);
    await failsWith(setStockUnitSellable(client, "nao-existe", true), "not_found");
  });
});

describe("reserva no checkout", () => {
  it("reserva cada item e diminui o disponível, sem baixar o saldo", async () => {
    const item = await product();
    await receive(item.sku, 10);
    await receive(item.sku, 10);
    await reserve(await order([item, 15]));
    expect(await balances(item.sku)).toEqual([
      [10, 10],
      [10, 5],
    ]);
  });

  it("reservar de novo substitui a reserva anterior do pedido", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 8]);
    await reserve(id);
    await reserve(id);
    expect(await balances(item.sku)).toEqual([[10, 8]]);
  });

  it("é tudo ou nada, e diz o que faltou", async () => {
    const [full, empty] = [await product(), await product()];
    await receive(full.sku, 10);
    const error = await failsWith(reserve(await order([full, 2], [empty, 1])), "insufficient");
    expect(error.sku).toBe(empty.sku);
    expect(await balances(full.sku)).toEqual([[10, 0]]);
  });

  it("respeita mínimo, passo e lote único", async () => {
    const cut = await product({ scale: 100, min: 50, step: 10, singleLot: true });
    await receive(cut.sku, 100);
    await receive(cut.sku, 100);
    await failsWith(reserve(await order([cut, 40])), "below_minimum");
    await failsWith(reserve(await order([cut, 55])), "off_step");
    await failsWith(reserve(await order([cut, 150])), "insufficient");
    await expect(reserve(await order([cut, 100]))).resolves.toHaveLength(1);
  });

  it("recusa produto desativado", async () => {
    const item = await product();
    await receive(item.sku, 10);
    await db.pool.query("UPDATE products SET active = false WHERE id = $1", [item.productId]);
    await failsWith(reserve(await order([item, 1])), "unavailable");
  });

  it("recusa pedido inexistente ou sem itens", async () => {
    await failsWith(reserve(999999), "not_found");
    await failsWith(reserve(await order()), "empty_order");
  });

  it("não vende duas vezes quando pedidos disputam o mesmo estoque", async () => {
    const [a, b] = [await product(), await product()];
    await receive(a.sku, 5);
    await receive(b.sku, 5);
    // Metade dos pedidos lista os itens na ordem inversa, o que causaria deadlock sem ordem fixa.
    const orders = [];
    for (let i = 0; i < 12; i++) {
      orders.push(i % 2 ? await order([a, 1], [b, 1]) : await order([b, 1], [a, 1]));
    }
    const results = await Promise.allSettled(orders.map(reserve));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "insufficient" });
    }
    expect(await balances(a.sku)).toEqual([[5, 5]]);
  });

  it("libera quando o cliente desiste", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 4]);
    await reserve(id);
    expect(await releaseOrderReservations(client, id)).toBe(1);
    expect(await balances(item.sku)).toEqual([[10, 0]]);
  });

  it("o job encerra as reservas vencidas", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 4]);
    await reserve(id);
    await expireReservations(id);
    expect(await releaseExpiredReservations(client)).toBeGreaterThanOrEqual(1);
    expect(await balances(item.sku)).toEqual([[10, 0]]);
  });
});

describe("baixa e devolução", () => {
  it("baixa o estoque ao confirmar o pagamento, uma única vez", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 4]);
    await reserve(id);
    expect(await confirmOrderSale(client, id)).toBe("confirmed");
    expect(await confirmOrderSale(client, id)).toBe("already_confirmed");
    expect(await balances(item.sku)).toEqual([[6, 0]]);
  });

  it("não baixa duas vezes com avisos de pagamento simultâneos", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 4]);
    await reserve(id);
    const results = await Promise.all([1, 2, 3, 4].map(() => confirmOrderSale(client, id)));
    expect(results.sort()).toEqual(["already_confirmed", "already_confirmed", "already_confirmed", "confirmed"]);
    expect(await balances(item.sku)).toEqual([[6, 0]]);
  });

  it("pagamento depois do vencimento baixa se ainda houver estoque", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 4]);
    await reserve(id);
    await expireReservations(id);
    expect(await confirmOrderSale(client, id)).toBe("confirmed");
    expect(await balances(item.sku)).toEqual([[6, 0]]);
  });

  it("pagamento depois do vencimento falha sem tomar o estoque de outro pedido", async () => {
    const item = await product();
    await receive(item.sku, 5);
    const late = await order([item, 4]);
    await reserve(late);
    await expireReservations(late);
    await reserve(await order([item, 4]));
    await failsWith(confirmOrderSale(client, late), "insufficient");
    expect(await balances(item.sku)).toEqual([[5, 4]]);
  });

  it("um pedido pago é baixado mesmo que a regra do produto tenha mudado", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 1]);
    await db.pool.query("UPDATE products SET min_quantity = 5, active = false WHERE id = $1", [item.productId]);
    expect(await confirmOrderSale(client, id)).toBe("confirmed");
  });

  it("devolve ao mesmo lote no cancelamento, uma única vez", async () => {
    const item = await product();
    await receive(item.sku, 3);
    await receive(item.sku, 10);
    const id = await order([item, 5]);
    await reserve(id);
    await confirmOrderSale(client, id);
    expect(await returnOrderStock(client, id, "Cancelado")).toBe(2);
    expect(await returnOrderStock(client, id, "Cancelado")).toBe(0);
    expect(await balances(item.sku)).toEqual([
      [3, 0],
      [10, 0],
    ]);
    // Um aviso de pagamento atrasado não baixa de novo um pedido cancelado.
    expect(await confirmOrderSale(client, id)).toBe("already_confirmed");
  });

  it("cancelar serve para antes e depois do pagamento", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const [pending, paid] = [await order([item, 2]), await order([item, 3])];
    await reserve(pending);
    await reserve(paid);
    await confirmOrderSale(client, paid);
    await cancelOrderStock(client, pending, "Desistência");
    await cancelOrderStock(client, paid, "Arrependimento");
    expect(await balances(item.sku)).toEqual([[10, 0]]);
  });

  it("não reserva um pedido que já foi baixado", async () => {
    const item = await product();
    await receive(item.sku, 10);
    const id = await order([item, 2]);
    await confirmOrderSale(client, id);
    await failsWith(reserve(id), "already_sold");
  });
});
