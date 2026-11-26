import { readFileSync } from "node:fs";
import { parseStoreConfig, validateStoreSettings } from "@skale/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSetupSql, setupPath } from "../scripts/build-schema";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase({ schema: "../../database/setup.sql", seed: false });
});
afterAll(async () => {
  await db.drop();
});

const settings = async () =>
  (await db.pool.query<{ key: string; value: unknown }>("SELECT key, value FROM store_settings ORDER BY key")).rows;

describe("database/setup.sql, a query única de um cliente novo", () => {
  it("está atualizada em relação ao schema e à configuração inicial", () => {
    expect(readFileSync(setupPath, "utf8").replaceAll("\r\n", "\n")).toBe(buildSetupSql());
  });

  it("deixa a loja configurada, só com chaves e valores válidos", async () => {
    const rows = await settings();
    expect(() => validateStoreSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])))).not.toThrow();
    expect(parseStoreConfig(rows)).toMatchObject({
      name: "Minha Loja",
      pricing: { pixDiscountBps: 0, cardSurchargeBps: 0 },
      stockUnit: { symbol: "un", scale: 1, min: 1, step: 1, singleLot: false },
      reservationTtlMinutes: 30,
      warnings: [],
    });
  });

  it("não traz dados de nenhum cliente nem de teste", async () => {
    const counts = await one(
      db.pool,
      `SELECT (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM categories) AS categories,
              (SELECT count(*)::int FROM products) AS products,
              (SELECT count(*)::int FROM coupons) AS coupons`,
    );
    expect(counts).toEqual({ users: 0, categories: 0, products: 0, coupons: 0 });
  });

  it("se for rodada de novo, falha sem alterar o que já foi configurado", async () => {
    await db.pool.query(`UPDATE store_settings SET value = '"Loja do Cliente"' WHERE key = 'store.name'`);
    const client = await db.pool.connect();
    try {
      await expect(client.query(readFileSync(setupPath, "utf8"))).rejects.toThrow("already exists");
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
    expect((await settings()).find((r) => r.key === "store.name")?.value).toBe("Loja do Cliente");
  });
});
