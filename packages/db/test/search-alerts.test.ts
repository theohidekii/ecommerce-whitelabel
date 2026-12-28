import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchProducts, suggestProducts } from "../src/catalog";
import { createDb, type Db } from "../src/client";
import { claimStockAlerts, requestStockAlert } from "../src/alerts";
import { receiveStock } from "../src/stock";
import { parseCatalogQuery } from "@skale/core";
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

const find = async (busca: string) =>
  (await searchProducts(client, parseCatalogQuery({ busca }))).items.map((p) => p.slug);

describe("busca", () => {
  it("acha sem acento, por várias palavras em qualquer ordem e pela categoria", async () => {
    expect(await find("puro linho")).toContain("linho-puro");
    expect(await find("algodao")).toContain("tricoline-lisa");
  });

  it("acha por descrição e código", async () => {
    expect(await find("caimento")).toContain("linho-puro");
    expect(await find("LIN-CRU")).toContain("linho-puro");
  });

  it("tolera um erro de digitação", async () => {
    expect(await find("tricolini")).toContain("tricoline-lisa");
    expect(await find("xyzxyz")).toEqual([]);
    expect(await find("%")).toEqual([]);
  });

  it("sugere poucos produtos, o nome parecido primeiro", async () => {
    const found = await suggestProducts(client, "linho");
    expect(found[0]?.name.toLowerCase()).toContain("linho");
    expect(found.length).toBeLessThanOrEqual(6);
    expect(await suggestProducts(client, "l")).toEqual([]);
  });
});

describe("avise-me quando chegar", () => {
  /** Variante sem estoque nenhum. */
  async function soldOut(sku: string) {
    const { id } = await one<{ id: string }>(
      db.pool,
      `WITH p AS (
         INSERT INTO products (category_id, name, slug, price_cents, unit_symbol, unit_scale, min_quantity,
           quantity_step, single_lot, weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit)
         SELECT min(id), $1, lower($1), 1000, 'un', 1, 2, 1, false, 1, 1, 1, 1 FROM categories RETURNING id)
       INSERT INTO product_variants (product_id, sku) SELECT id, $1 FROM p RETURNING id`,
      [sku],
    );
    return Number(id);
  }
  const claimed = async () => {
    const sent: { email: string; productName: string }[] = [];
    await claimStockAlerts(client, async (_tx, alert) => void sent.push(alert));
    return sent;
  };

  it("avisa uma vez, só quando há o mínimo à venda", async () => {
    const variant = await soldOut("AVISO-1");
    expect(await requestStockAlert(client, variant, " A@Example.test ")).toBe("saved");
    expect(await requestStockAlert(client, variant, "a@example.test")).toBe("saved");
    expect(await claimed()).toEqual([]);
    await receiveStock(client, { sku: "AVISO-1", quantity: 1 });
    expect(await claimed()).toEqual([]);
    await receiveStock(client, { sku: "AVISO-1", quantity: 1, code: "AVISO-1B" });
    expect(await claimed()).toMatchObject([{ email: "a@example.test", productName: "AVISO-1", slug: "aviso-1" }]);
    expect(await claimed()).toEqual([]);
  });

  it("recusa produto disponível ou inexistente e limita pedidos por e-mail", async () => {
    const available = await one<{ id: string }>(db.pool, "SELECT id FROM product_variants WHERE sku = 'LIN-CRU'");
    expect(await requestStockAlert(client, Number(available.id), "b@example.test")).toBe("available");
    expect(await requestStockAlert(client, 999_999, "b@example.test")).toBe("unavailable");
    const results = [];
    for (let i = 0; i < 12; i++) results.push(await requestStockAlert(client, await soldOut(`LIM-${i}`), "c@example.test"));
    expect(results.filter((r) => r === "saved")).toHaveLength(10);
    expect(results.at(-1)).toBe("full");
  });

  it("não perde o pedido se o envio falhar ao entrar na fila", async () => {
    const variant = await soldOut("AVISO-2");
    await requestStockAlert(client, variant, "d@example.test");
    await receiveStock(client, { sku: "AVISO-2", quantity: 5 });
    await expect(
      claimStockAlerts(client, async () => {
        throw new Error("fila fora");
      }),
    ).rejects.toThrow("fila fora");
    expect((await claimed()).map((a) => a.email)).toContain("d@example.test");
  });
});
