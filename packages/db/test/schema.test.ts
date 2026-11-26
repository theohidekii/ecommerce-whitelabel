import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSchemaSql, schemaPath } from "../scripts/build-schema";
import * as schema from "../schema";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(async () => {
  await db.drop();
});

describe("schema.sql em banco vazio", () => {
  it("está atualizado em relação às migrations", () => {
    expect(readFileSync(schemaPath, "utf8").replaceAll("\r\n", "\n")).toBe(buildSchemaSql());
  });

  it("cria as 24 tabelas, cada uma com created_at e updated_at", async () => {
    const { rows } = await db.pool.query(`
      SELECT t.table_name, count(c.column_name)::int AS stamps
      FROM information_schema.tables t
      LEFT JOIN information_schema.columns c
        ON c.table_schema = t.table_schema AND c.table_name = t.table_name
       AND c.column_name IN ('created_at', 'updated_at')
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      GROUP BY t.table_name`);
    expect(rows).toHaveLength(24);
    expect(rows.filter((r) => r.stamps !== 2)).toEqual([]);
  });

  it("não deixa nada para o drizzle migrate aplicar de novo", async () => {
    const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
    await expect(migrate(drizzle(db.pool), { migrationsFolder })).resolves.toBeUndefined();
  });

  it("deixa a fila do pg-boss pronta para uso sem migrar", async () => {
    const boss = new PgBoss({ connectionString: db.url, migrate: false, createSchema: false });
    await boss.start();
    await boss.createQueue("teste");
    expect(await boss.send("teste", { ok: true })).toBeTruthy();
    await boss.stop();
  });

  it("é legível pelo Drizzle com nomes em snake_case", async () => {
    const orm = drizzle(db.pool, { schema, casing: "snake_case" });
    const rows = await orm.select().from(schema.products);
    expect(rows).toHaveLength(5);
    expect(rows[0]?.priceCents).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ unitSymbol: "m", unitScale: 100, minQuantity: 50, singleLot: true });
  });
});

describe("seed.sql", () => {
  it("começa sem desconto no PIX e sem acréscimo no cartão", async () => {
    const { rows } = await db.pool.query(
      "SELECT key, value FROM store_settings WHERE key LIKE 'pricing.%' ORDER BY key",
    );
    expect(rows).toEqual([
      { key: "pricing.card_surcharge_bps", value: 0 },
      { key: "pricing.pix_discount_bps", value: 0 },
    ]);
  });

  it("carrega 3 categorias, 5 produtos, 2 rolos por produto e 1 cupom", async () => {
    const counts = await one(
      db.pool,
      `SELECT (SELECT count(*)::int FROM categories) AS categories,
              (SELECT count(*)::int FROM products) AS products,
              (SELECT count(*)::int FROM coupons) AS coupons`,
    );
    expect(counts).toEqual({ categories: 3, products: 5, coupons: 1 });

    const { rows } = await db.pool.query(`
      SELECT count(u.id)::int AS rolls
      FROM products p
      JOIN product_variants v ON v.product_id = p.id
      JOIN stock_units u ON u.variant_id = v.id
      GROUP BY p.id`);
    expect(rows.map((r) => r.rolls)).toEqual([2, 2, 2, 2, 2]);
  });
});
