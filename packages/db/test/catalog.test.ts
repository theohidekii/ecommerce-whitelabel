import type { CatalogQuery } from "@skale/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addProductImage,
  getProductBySlug,
  listCategories,
  listFeaturedProducts,
  listRelatedProducts,
  removeProductImage,
  reorderProductImages,
  searchProducts,
  setCoverImage,
} from "../src/catalog";
import { createDb, type Db } from "../src/client";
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

const cut = { minCm: 50, stepCm: 10 };

const query = (over: Partial<CatalogQuery> = {}): CatalogQuery => ({
  search: null,
  categories: [],
  minPriceCents: null,
  maxPriceCents: null,
  onSale: false,
  inStock: false,
  featured: false,
  sort: "name",
  page: 1,
  ...over,
});

const slugs = async (over: Partial<CatalogQuery> = {}) =>
  (await searchProducts(client, query(over), cut)).items.map((item) => item.slug);

/** Executa `run` dentro de uma alteração que é desfeita no fim. */
async function withChange(change: string, undo: string, run: () => Promise<void>) {
  await db.pool.query(change);
  try {
    await run();
  } finally {
    await db.pool.query(undo);
  }
}

describe("listagem", () => {
  it("ordena por nome e informa o total", async () => {
    const result = await searchProducts(client, query(), cut);
    expect(result).toMatchObject({ total: 5, page: 1, pageCount: 1 });
    expect(result.items.map((item) => item.slug)).toEqual([
      "linho-misto",
      "linho-puro",
      "meia-malha-penteada",
      "sarja-leve",
      "tricoline-lisa",
    ]);
    expect(result.items[0]).toMatchObject({
      name: "Linho Misto",
      categoryName: "Linho",
      priceCents: 5490,
      variesByVariant: false,
      compareAtPriceCents: null,
      coverKey: null,
      inStock: true,
    });
  });

  it("filtra por uma ou várias categorias", async () => {
    expect(await slugs({ categories: ["linho"] })).toEqual(["linho-misto", "linho-puro"]);
    expect(await slugs({ categories: ["linho", "malhas"] })).toHaveLength(3);
    expect(await slugs({ categories: ["nao-existe"] })).toEqual([]);
  });

  it("busca por parte do nome, sem diferenciar maiúsculas nem acentos", async () => {
    await withChange(
      "UPDATE products SET name = 'Algodão Cru' WHERE slug = 'sarja-leve'",
      "UPDATE products SET name = 'Sarja Leve' WHERE slug = 'sarja-leve'",
      async () => {
        expect(await slugs({ search: "ALGODAO" })).toEqual(["sarja-leve"]);
      },
    );
    expect(await slugs({ search: "linho" })).toEqual(["linho-misto", "linho-puro"]);
  });

  it("trata % e _ como texto, não como curinga", async () => {
    expect(await slugs({ search: "%" })).toEqual([]);
    expect(await slugs({ search: "_" })).toEqual([]);
    expect(await slugs({ search: "' OR 1=1 --" })).toEqual([]);
  });

  it("filtra por faixa de preço e ordena por preço", async () => {
    expect(await slugs({ minPriceCents: 3000, maxPriceCents: 4000, sort: "price_asc" })).toEqual([
      "meia-malha-penteada",
      "sarja-leve",
    ]);
    expect((await slugs({ sort: "price_desc" }))[0]).toBe("linho-puro");
  });

  it("usa o menor preço entre as variantes ativas", async () => {
    await withChange(
      "UPDATE product_variants SET price_per_meter_cents = 1000 WHERE sku = 'LIN-CRU'",
      "UPDATE product_variants SET price_per_meter_cents = NULL WHERE sku = 'LIN-CRU'",
      async () => {
        const [first] = (await searchProducts(client, query({ sort: "price_asc" }), cut)).items;
        expect(first).toMatchObject({ slug: "linho-puro", priceCents: 1000, variesByVariant: true });
        expect(await slugs({ maxPriceCents: 1500 })).toEqual(["linho-puro"]);
      },
    );
  });

  it("filtra promoção e destaque", async () => {
    expect(await slugs({ onSale: true })).toEqual(["sarja-leve"]);
    expect(await slugs({ featured: true })).toEqual(["linho-puro", "tricoline-lisa"]);
    expect((await slugs({ sort: "featured" })).slice(0, 2)).toEqual(["linho-puro", "tricoline-lisa"]);
    expect((await slugs({ sort: "sale" }))[0]).toBe("sarja-leve");
  });

  it("só considera em estoque quem tem uma peça do tamanho do corte mínimo", async () => {
    // A maior peça da tricoline tem 50 m.
    await withChange(
      "UPDATE products SET min_cut_cm = 5001 WHERE slug = 'tricoline-lisa'",
      "UPDATE products SET min_cut_cm = NULL WHERE slug = 'tricoline-lisa'",
      async () => {
        expect(await slugs({ inStock: true })).not.toContain("tricoline-lisa");
        const all = (await searchProducts(client, query(), cut)).items;
        expect(all.find((item) => item.slug === "tricoline-lisa")?.inStock).toBe(false);
      },
    );
    expect(await slugs({ inStock: true })).toHaveLength(5);
  });

  it.each([
    ["produto inativo", "products SET active", "slug = 'linho-puro'"],
    ["categoria inativa", "categories SET active", "slug = 'linho'"],
    ["produto sem variante ativa", "product_variants SET active", "sku LIKE 'LIN-%'"],
  ])("esconde %s", async (_label, set, where) => {
    await withChange(`UPDATE ${set} = false WHERE ${where}`, `UPDATE ${set} = true WHERE ${where}`, async () => {
      expect(await slugs()).not.toContain("linho-puro");
      expect(await getProductBySlug(client, "linho-puro")).toBeNull();
    });
  });

  it("pagina e corrige uma página além do fim", async () => {
    const second = await searchProducts(client, query({ page: 2 }), cut, 2);
    expect(second).toMatchObject({ total: 5, page: 2, pageCount: 3 });
    expect(second.items.map((item) => item.slug)).toEqual(["meia-malha-penteada", "sarja-leve"]);
    expect(await searchProducts(client, query({ page: 99 }), cut, 2)).toMatchObject({ page: 3, pageCount: 3 });
  });

  it("conta os produtos visíveis por categoria, na ordem definida", async () => {
    expect(await listCategories(client)).toEqual([
      { slug: "algodao", name: "Algodão", productCount: 2 },
      { slug: "linho", name: "Linho", productCount: 2 },
      { slug: "malhas", name: "Malhas", productCount: 1 },
    ]);
  });

  it("mostra destaques e, sem nenhum, os mais novos", async () => {
    expect((await listFeaturedProducts(client, cut, 3)).map((item) => item.slug)).toEqual([
      "linho-puro",
      "tricoline-lisa",
    ]);
    await withChange(
      "UPDATE products SET featured = false",
      "UPDATE products SET featured = true WHERE slug IN ('linho-puro', 'tricoline-lisa')",
      async () => {
        expect(await listFeaturedProducts(client, cut, 3)).toHaveLength(3);
      },
    );
  });
});

describe("página de produto", () => {
  it("traz opções, variantes ativas e estoque por variante", async () => {
    const product = await getProductBySlug(client, "tricoline-lisa");
    expect(product).toMatchObject({
      name: "Tricoline Lisa",
      category: { slug: "algodao", name: "Algodão" },
      boltWidthCm: 150,
      options: [{ name: "Cor", values: ["Azul", "Branco"] }],
      images: [],
    });
    expect(product?.variants.map((v) => [v.sku, v.availableCm, v.largestPieceCm, v.imageIds])).toEqual([
      ["TRI-AZUL", 5000, 5000, []],
      ["TRI-BRANCO", 4000, 4000, []],
    ]);
  });

  it("não traz variante inativa", async () => {
    await withChange(
      "UPDATE product_variants SET active = false WHERE sku = 'TRI-AZUL'",
      "UPDATE product_variants SET active = true WHERE sku = 'TRI-AZUL'",
      async () => {
        const product = await getProductBySlug(client, "tricoline-lisa");
        expect(product?.variants.map((v) => v.sku)).toEqual(["TRI-BRANCO"]);
      },
    );
  });

  it("devolve nulo para slug inexistente", async () => {
    expect(await getProductBySlug(client, "nao-existe")).toBeNull();
  });

  it("sugere outros produtos da mesma categoria", async () => {
    const product = await getProductBySlug(client, "linho-puro");
    const related = await listRelatedProducts(client, product!, cut);
    expect(related.map((item) => item.slug)).toEqual(["linho-misto"]);
  });
});

describe("imagens", () => {
  let productId: number;
  beforeAll(async () => {
    const row = await one<{ id: string }>(db.pool, "SELECT id FROM products WHERE slug = 'sarja-leve'");
    productId = Number(row.id);
  });
  beforeEach(async () => {
    await db.pool.query("DELETE FROM product_images");
  });

  const add = (key: string) => addProductImage(client, { productId, storageKey: key, altText: null });
  const images = async () =>
    (await getProductBySlug(client, "sarja-leve"))!.images.map((i) => [i.storageKey, i.isCover]);

  it("entra no fim da ordem, e a primeira vira capa", async () => {
    await add("a");
    await add("b");
    expect(await images()).toEqual([
      ["a", true],
      ["b", false],
    ]);
    const list = (await searchProducts(client, query({ search: "sarja" }), cut)).items;
    expect(list[0]?.coverKey).toBe("a");
  });

  it("não cria duas capas quando duas imagens chegam juntas", async () => {
    await Promise.all([add("a"), add("b"), add("c")]);
    expect((await images()).filter(([, cover]) => cover)).toHaveLength(1);
  });

  it("troca a capa", async () => {
    await add("a");
    const b = await add("b");
    expect(await setCoverImage(client, productId, b.id)).toBe(true);
    expect(await images()).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });

  it("reordena", async () => {
    const [a, b, c] = [await add("a"), await add("b"), await add("c")];
    await reorderProductImages(client, productId, [c.id, a.id, b.id]);
    expect((await images()).map(([key]) => key)).toEqual(["c", "a", "b"]);
  });

  it("recusa ordem incompleta, repetida ou com imagem de outro produto, sem alterar nada", async () => {
    const [a, b] = [await add("a"), await add("b")];
    for (const ids of [[b.id], [b.id, b.id], [b.id, a.id, 999999], [b.id, 999999]]) {
      await expect(reorderProductImages(client, productId, ids)).rejects.toThrow("ordem");
    }
    expect((await images()).map(([key]) => key)).toEqual(["a", "b"]);
  });

  it("ao remover a capa, promove a próxima e devolve a chave para apagar no R2", async () => {
    const a = await add("a");
    await add("b");
    expect(await removeProductImage(client, productId, a.id)).toBe("a");
    expect(await images()).toEqual([["b", true]]);
  });

  it("não mexe em imagem de outro produto", async () => {
    const a = await add("a");
    await add("b");
    expect(await removeProductImage(client, productId + 1, a.id)).toBeNull();
    expect(await setCoverImage(client, productId + 1, a.id)).toBe(false);
    expect(await images()).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });
});
