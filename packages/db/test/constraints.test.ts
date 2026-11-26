import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrderItem, createRoll, createTestDatabase, one, reserveSql, saleSql, type TestDatabase } from "./helpers";

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(async () => {
  await db.drop();
});

const rejects = (constraint: string, text: string, values: unknown[] = []) =>
  expect(db.pool.query(text, values)).rejects.toMatchObject({ constraint });

const availability = (unit: string) =>
  one<{ balance_cm: number; reserved_cm: number; available_cm: number }>(
    db.pool,
    "SELECT balance_cm, reserved_cm, available_cm FROM stock_unit_availability WHERE stock_unit_id = $1",
    [unit],
  );

describe("catálogo", () => {
  it("rejeita preço zero", () =>
    rejects("products_price_positive", "UPDATE products SET price_per_meter_cents = 0"));

  it("rejeita preço 'de' menor que o atual", () =>
    rejects("products_compare_at_above_price", "UPDATE products SET compare_at_price_per_meter_cents = 1"));

  it("não liga a variante de um produto à imagem de outro", async () => {
    const image = await one<{ id: string; product_id: string }>(
      db.pool,
      `INSERT INTO product_images (product_id, storage_key)
       SELECT product_id, 'k' FROM product_variants WHERE sku = 'TRI-AZUL' RETURNING id, product_id`,
    );
    await rejects(
      "product_variant_images_variant_fk",
      `INSERT INTO product_variant_images (product_id, variant_id, image_id)
       SELECT $1, id, $2 FROM product_variants WHERE sku = 'LIN-CRU'`,
      [image.product_id, image.id],
    );
  });

  it("aceita só uma capa por produto", async () => {
    const insert = `INSERT INTO product_images (product_id, storage_key, is_cover)
      SELECT product_id, 'c', true FROM product_variants WHERE sku = 'LIN-CRU'`;
    await db.pool.query(insert);
    await rejects("product_images_one_cover", insert);
  });
});

describe("usuários, cupons e pedidos", () => {
  it("trata e-mail sem diferenciar maiúsculas", async () => {
    const insert = "INSERT INTO users (name, email, password_hash) VALUES ('a', $1, 'x')";
    await db.pool.query(insert, ["a@example.test"]);
    await rejects("users_email_lower_unique", insert, ["A@Example.test"]);
  });

  it("exige que o valor do cupom combine com o tipo", () =>
    rejects("coupons_value_matches_type", "INSERT INTO coupons (code, type, amount_cents) VALUES ('X', 'percent', 100)"));

  it("exige código de cupom normalizado", () =>
    rejects("coupons_code_normalized", "INSERT INTO coupons (code, type, amount_cents) VALUES (' x', 'fixed', 100)"));

  it("calcula o total do item arredondando meio centavo para cima", async () => {
    const item = await createOrderItem(db.pool, 125); // 1,25 m x R$ 24,90 = R$ 31,125
    const row = await one(db.pool, "SELECT total_cents FROM order_items WHERE id = $1", [item]);
    expect(row).toEqual({ total_cents: 3113 });
  });

  it("rejeita total de pedido inconsistente", () =>
    rejects(
      "orders_total_consistent",
      "INSERT INTO orders (guest_token, subtotal_cents, total_cents) VALUES (gen_random_uuid(), 1000, 1)",
    ));

  it("aceita acréscimo no cartão somado ao total", async () => {
    const { rowCount } = await db.pool.query(
      `INSERT INTO orders (guest_token, subtotal_cents, card_surcharge_cents, total_cents)
       VALUES (gen_random_uuid(), 1000, 50, 1050)`,
    );
    expect(rowCount).toBe(1);
  });

  it("rejeita acréscimo negativo", () =>
    rejects(
      "orders_amounts_positive",
      `INSERT INTO orders (guest_token, subtotal_cents, card_surcharge_cents, total_cents)
       VALUES (gen_random_uuid(), 1000, -50, 950)`,
    ));

  it("rejeita pedido sem dono", () => rejects("orders_has_owner", "INSERT INTO orders DEFAULT VALUES"));

  it("atualiza updated_at sozinho", async () => {
    const row = await one<{ changed: boolean }>(
      db.pool,
      "UPDATE categories SET name = name WHERE slug = 'linho' RETURNING updated_at > created_at AS changed",
    );
    expect(row.changed).toBe(true);
  });
});

describe("estoque", () => {
  it("não aceita UPDATE, DELETE nem TRUNCATE no ledger", async () => {
    await rejects("stock_ledger_append_only", "UPDATE stock_ledger SET length_cm = 1");
    await rejects("stock_ledger_append_only", "DELETE FROM stock_ledger");
    await rejects("stock_ledger_append_only", "TRUNCATE stock_ledger");
  });

  it("não aceita alterar o audit_log", async () => {
    await db.pool.query("INSERT INTO audit_log (action, entity_type) VALUES ('a', 'b')");
    await rejects("audit_log_append_only", "DELETE FROM audit_log");
  });

  it("exige o sinal certo para cada tipo de lançamento", async () => {
    const roll = await createRoll(db.pool, 500);
    await rejects(
      "stock_ledger_sign_matches_type",
      "INSERT INTO stock_ledger (stock_unit_id, entry_type, length_cm) VALUES ($1, 'sale', 10)",
      [roll],
    );
  });

  it("nunca deixa o saldo negativo", async () => {
    const roll = await createRoll(db.pool, 100);
    await rejects("stock_insufficient", saleSql, [roll, -101, null]);
  });

  it("não reserva mais do que o disponível", async () => {
    const roll = await createRoll(db.pool, 300);
    await db.pool.query(reserveSql, [roll, await createOrderItem(db.pool), 200]);
    await rejects("stock_insufficient", reserveSql, [roll, await createOrderItem(db.pool), 101]);
    expect(await availability(roll)).toEqual({ balance_cm: 300, reserved_cm: 200, available_cm: 100 });
  });

  it("não vende o que está reservado para outro pedido", async () => {
    const roll = await createRoll(db.pool, 300);
    await db.pool.query(reserveSql, [roll, await createOrderItem(db.pool), 200]);
    await rejects("stock_insufficient", saleSql, [roll, -150, null]);
  });

  it("não reserva rolo bloqueado", async () => {
    const roll = await createRoll(db.pool, 300);
    await db.pool.query("UPDATE stock_units SET sellable = false WHERE id = $1", [roll]);
    await rejects("stock_unit_blocked", reserveSql, [roll, await createOrderItem(db.pool), 100]);
  });

  it("baixa a reserva uma única vez", async () => {
    const roll = await createRoll(db.pool, 500);
    const { id } = await one<{ id: string }>(db.pool, reserveSql, [roll, await createOrderItem(db.pool), 100]);
    await db.pool.query(saleSql, [roll, -100, id]);
    await rejects("stock_ledger_reservation_entry_unique", saleSql, [roll, -100, id]);
    await db.pool.query("UPDATE reservations SET status = 'consumed' WHERE id = $1", [id]);
    expect(await availability(roll)).toEqual({ balance_cm: 400, reserved_cm: 0, available_cm: 400 });
  });

  it("não reativa reserva encerrada", async () => {
    const roll = await createRoll(db.pool, 500);
    const { id } = await one<{ id: string }>(db.pool, reserveSql, [roll, await createOrderItem(db.pool), 100]);
    await db.pool.query("UPDATE reservations SET status = 'released' WHERE id = $1", [id]);
    await rejects("reservations_closed", "UPDATE reservations SET status = 'active' WHERE id = $1", [id]);
  });

  it("libera o metro de uma reserva vencida e o job a encerra", async () => {
    const roll = await createRoll(db.pool, 100);
    const { id } = await one<{ id: string }>(
      db.pool,
      `INSERT INTO reservations (stock_unit_id, order_item_id, length_cm, expires_at)
       VALUES ($1, $2, 100, clock_timestamp() + interval '200 milliseconds') RETURNING id`,
      [roll, await createOrderItem(db.pool)],
    );
    await db.pool.query("SELECT pg_sleep(0.3)");
    expect((await availability(roll)).available_cm).toBe(100);
    await db.pool.query(reserveSql, [roll, await createOrderItem(db.pool), 100]);

    await db.pool.query("SELECT release_expired_reservations()");
    expect(await one(db.pool, "SELECT status FROM reservations WHERE id = $1", [id])).toEqual({ status: "expired" });

    // Pagamento que chega depois do vencimento não pode tomar o metro já reservado por outro.
    await rejects("stock_insufficient", saleSql, [roll, -100, id]);
  });

  it("informa a maior peça contínua por variante", async () => {
    const row = await one(
      db.pool,
      `SELECT a.available_cm, a.largest_piece_cm FROM variant_availability a
       JOIN product_variants v ON v.id = a.variant_id WHERE v.sku = 'LMI-AREIA'`,
    );
    expect(row).toEqual({ available_cm: 4300, largest_piece_cm: 3500 });
  });
});

describe("webhooks", () => {
  it("ignora evento repetido pela chave única", async () => {
    const insert = `INSERT INTO webhook_events (provider, event_key, signature_valid, payload)
      VALUES ('mercado_pago', 'evt-1', true, '{}') ON CONFLICT (provider, event_key) DO NOTHING`;
    expect((await db.pool.query(insert)).rowCount).toBe(1);
    expect((await db.pool.query(insert)).rowCount).toBe(0);
  });
});
