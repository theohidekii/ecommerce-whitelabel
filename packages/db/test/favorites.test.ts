import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser } from "../src/auth";
import { createDb, type Db } from "../src/client";
import { addFavorite, isFavorite, listFavoriteProducts, MAX_FAVORITES, removeFavorite } from "../src/catalog";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

vi.setConfig({ testTimeout: 30_000 });

let db: TestDatabase;
let client: Db;
let ana: number;
let bia: number;

beforeAll(async () => {
  db = await createTestDatabase();
  client = createDb(db.url);
  const create = (email: string) =>
    createUser(client, { name: "Cliente", email, password: "senha bem comprida", role: "customer" });
  ana = await create("ana@example.test");
  bia = await create("bia@example.test");
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});
beforeEach(async () => {
  await db.pool.query("DELETE FROM favorites");
  await db.pool.query("UPDATE products SET active = true");
});

const productId = async (slug: string) =>
  Number((await one<{ id: string }>(db.pool, "SELECT id FROM products WHERE slug = $1", [slug])).id);
const names = async (userId: number) => (await listFavoriteProducts(client, userId)).map((p) => p.slug);

describe("lista de desejos", () => {
  it("guarda uma vez só, o mais recente primeiro, com preço e disponibilidade", async () => {
    const [first, second] = [await productId("tricoline-lisa"), await productId("linho-puro")];
    expect(await addFavorite(client, ana, first)).toBe("added");
    expect(await addFavorite(client, ana, first)).toBe("added");
    await addFavorite(client, ana, second);
    expect(await names(ana)).toEqual(["linho-puro", "tricoline-lisa"]);
    expect((await listFavoriteProducts(client, ana))[0]).toMatchObject({
      priceCents: expect.any(Number),
      inStock: expect.any(Boolean),
    });
    expect(await isFavorite(client, ana, first)).toBe(true);
  });

  it("cada cliente vê e apaga só a própria lista", async () => {
    const id = await productId("tricoline-lisa");
    await addFavorite(client, ana, id);
    expect(await names(bia)).toEqual([]);
    expect(await isFavorite(client, bia, id)).toBe(false);
    await removeFavorite(client, bia, id);
    expect(await names(ana)).toEqual(["tricoline-lisa"]);
    await removeFavorite(client, ana, id);
    expect(await names(ana)).toEqual([]);
  });

  it("não aceita produto inexistente ou fora da loja, e esconde o que saiu dela", async () => {
    const id = await productId("tricoline-lisa");
    expect(await addFavorite(client, ana, 999_999)).toBe("unavailable");
    await addFavorite(client, ana, id);
    await db.pool.query("UPDATE products SET active = false WHERE id = $1", [id]);
    expect(await names(ana)).toEqual([]);
    expect(await addFavorite(client, bia, id)).toBe("unavailable");
    await db.pool.query("UPDATE products SET active = true WHERE id = $1", [id]);
    expect(await names(ana)).toEqual(["tricoline-lisa"]);
  });

  it("tem um limite por conta, mesmo com pedidos simultâneos", async () => {
    await db.pool.query(
      `WITH p AS (
         INSERT INTO products (category_id, name, slug, price_cents, unit_symbol, unit_scale, min_quantity,
           quantity_step, single_lot, weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit)
         SELECT min(c.id), 'Extra ' || n, 'extra-' || n, 100, 'un', 1, 1, 1, false, 1, 1, 1, 1
         FROM categories c, generate_series(1, $1::int) n GROUP BY n RETURNING id, slug)
       INSERT INTO product_variants (product_id, sku) SELECT id, slug FROM p`,
      [MAX_FAVORITES + 5],
    );
    const { rows } = await db.pool.query<{ id: string }>("SELECT id FROM products WHERE slug LIKE 'extra-%'");
    const ids = rows.map((row) => Number(row.id));
    for (const id of ids.slice(0, MAX_FAVORITES - 2)) await addFavorite(client, ana, id);
    const results = await Promise.all(ids.slice(MAX_FAVORITES - 2).map((id) => addFavorite(client, ana, id)));
    expect(results.filter((r) => r === "added")).toHaveLength(2);
    expect(results.filter((r) => r === "full")).toHaveLength(5);
    // Repetir o que já está na lista cheia continua valendo.
    expect(await addFavorite(client, ana, ids[0]!)).toBe("added");
  });
});
