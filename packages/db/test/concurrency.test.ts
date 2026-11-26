import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrderItem, createRoll, createTestDatabase, one, reserveSql, saleSql, type TestDatabase } from "./helpers";

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(async () => {
  await db.drop();
});

/** Espera até a consulta da outra conexão estar parada em um lock. */
async function waitUntilBlocked(pid: number) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await db.pool.query(
      "SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'",
      [pid],
    );
    if (rows.length > 0) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error("A segunda transação não ficou bloqueada");
}

/**
 * Abre duas transações que realmente se sobrepõem: A grava, B tenta gravar e
 * fica bloqueada, A confirma. Devolve o resultado de B.
 */
async function race(
  isolation: "READ COMMITTED" | "REPEATABLE READ",
  first: (client: pg.PoolClient) => Promise<unknown>,
  second: (client: pg.PoolClient) => Promise<unknown>,
) {
  const a = await db.pool.connect();
  const b = await db.pool.connect();
  try {
    await a.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    await b.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    // Fixa o snapshot de B antes de A gravar.
    const { pid } = await one<{ pid: number }>(b, "SELECT pg_backend_pid() AS pid");
    await first(a);
    const pending = second(b).then(
      () => null,
      (error: { code?: string; constraint?: string }) => error,
    );
    await waitUntilBlocked(pid);
    await a.query("COMMIT");
    const error = await pending;
    await b.query(error ? "ROLLBACK" : "COMMIT");
    return error;
  } finally {
    a.release();
    b.release();
  }
}

const balanceOf = (unit: string) =>
  one(db.pool, "SELECT balance_cm, reserved_cm FROM stock_unit_availability WHERE stock_unit_id = $1", [unit]);

describe("duas compras simultâneas do mesmo rolo", () => {
  it("só uma reserva passa", async () => {
    const roll = await createRoll(db.pool, 100);
    const [itemA, itemB] = [await createOrderItem(db.pool), await createOrderItem(db.pool)];
    const error = await race(
      "READ COMMITTED",
      (a) => a.query(reserveSql, [roll, itemA, 80]),
      (b) => b.query(reserveSql, [roll, itemB, 80]),
    );
    expect(error).toMatchObject({ constraint: "stock_insufficient" });
    expect(await balanceOf(roll)).toEqual({ balance_cm: 100, reserved_cm: 80 });
  });

  it("só uma baixa passa", async () => {
    const roll = await createRoll(db.pool, 100);
    const error = await race(
      "READ COMMITTED",
      (a) => a.query(saleSql, [roll, -80, null]),
      (b) => b.query(saleSql, [roll, -80, null]),
    );
    expect(error).toMatchObject({ constraint: "stock_insufficient" });
    expect(await balanceOf(roll)).toEqual({ balance_cm: 20, reserved_cm: 0 });
  });

  it("em REPEATABLE READ a segunda falha por serialização, sem venda dupla", async () => {
    const roll = await createRoll(db.pool, 100);
    const error = await race(
      "REPEATABLE READ",
      (a) => a.query(saleSql, [roll, -80, null]),
      (b) => b.query(saleSql, [roll, -80, null]),
    );
    expect(error).toMatchObject({ code: "40001" });
    expect(await balanceOf(roll)).toEqual({ balance_cm: 20, reserved_cm: 0 });
  });

  it("vinte reservas em paralelo nunca ultrapassam o rolo", async () => {
    const roll = await createRoll(db.pool, 500);
    const items = [];
    for (let i = 0; i < 20; i++) items.push(await createOrderItem(db.pool));
    const results = await Promise.allSettled(items.map((item) => db.pool.query(reserveSql, [roll, item, 100])));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await balanceOf(roll)).toEqual({ balance_cm: 500, reserved_cm: 500 });
  });
});
