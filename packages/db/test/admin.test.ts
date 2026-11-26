import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AdminError,
  createCategory,
  createCoupon,
  createProduct,
  dashboardCounts,
  deleteCategory,
  getAdminProduct,
  listAdminOrders,
  listAdminProducts,
  listAllCategories,
  listCoupons,
  saveVariant,
  setCouponActive,
  updateCategory,
  updateProduct,
  type ProductInput,
} from "../src/admin";
import { getProductBySlug } from "../src/catalog";
import { createDb, type Db } from "../src/client";
import { receiveStock } from "../src/stock";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

let db: TestDatabase;
let client: Db;
let categoryId: number;
let actor: number;

beforeAll(async () => {
  db = await createTestDatabase({ seed: false });
  client = createDb(db.url);
  const row = await one<{ id: string }>(
    db.pool,
    "INSERT INTO users (name, email, password_hash, role) VALUES ('a', 'a@example.test', 'x', 'store_admin') RETURNING id",
  );
  actor = Number(row.id);
  categoryId = await createCategory(client, actor, { name: "Tecidos Finos" });
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

const input = (over: Partial<ProductInput> = {}): ProductInput => ({
  categoryId,
  name: "Produto Ágil",
  shortDescription: null,
  description: "d",
  brand: null,
  priceCents: 1000,
  compareAtPriceCents: null,
  pixDiscountBps: null,
  specs: {},
  featured: false,
  active: true,
  minQuantity: 1,
  quantityStep: 1,
  singleLot: false,
  weightGramsPerUnit: 100,
  packageLengthCm: 20,
  packageWidthCm: 15,
  packageHeightMmPerUnit: 10,
  ...over,
});

const unit = { symbol: "un", scale: 1 };

const create = (over: Partial<ProductInput> = {}, sku = `SKU-${Math.random().toString(36).slice(2, 8)}`) =>
  createProduct(client, actor, input(over), { unit, sku });

describe("produtos (AdminProductCrudTest)", () => {
  it("cria com endereço próprio, a variante padrão e a unidade escolhida", async () => {
    const id = await createProduct(client, actor, input({ brand: "Marca", shortDescription: "curta" }), {
      unit: { symbol: "m", scale: 100 },
      sku: "AG-1",
    });
    const product = await getAdminProduct(client, id);
    expect(product).toMatchObject({
      slug: "produto-agil",
      brand: "Marca",
      shortDescription: "curta",
      unitSymbol: "m",
      unitScale: 100,
      variants: [{ sku: "AG-1", optionValues: {} }],
    });
    expect(await getProductBySlug(client, "produto-agil")).not.toBeNull();
  });

  it("numera o endereço quando o nome se repete, e o mantém ao editar", async () => {
    const first = await create({ name: "Igual" });
    const second = await create({ name: "Igual" });
    expect((await getAdminProduct(client, second))?.slug).toBe("igual-2");
    await updateProduct(client, actor, first, input({ name: "Outro Nome", priceCents: 2000 }));
    expect(await getAdminProduct(client, first)).toMatchObject({ slug: "igual", name: "Outro Nome", priceCents: 2000 });
  });

  it("traduz as regras do banco em mensagens", async () => {
    await expect(create({ priceCents: 0 })).rejects.toThrow("preço");
    await expect(create({ compareAtPriceCents: 10 })).rejects.toThrow("maior");
    await expect(create({ categoryId: 999999 })).rejects.toThrow("Categoria");
    await create({}, "REPETIDO");
    await expect(create({}, "REPETIDO")).rejects.toBeInstanceOf(AdminError);
    await expect(updateProduct(client, actor, 999999, input())).rejects.toThrow("não encontrado");
  });

  it("lista com estoque disponível e filtra por nome ou SKU", async () => {
    await create({ name: "Listável" }, "LST-9");
    await receiveStock(client, { sku: "LST-9", quantity: 7 });
    const found = await listAdminProducts(client, { search: "lst-9" });
    expect(found).toMatchObject([{ name: "Listável", available: 7, categoryName: "Tecidos Finos" }]);
    expect((await listAdminProducts(client, { search: "listável" }))[0]?.name).toBe("Listável");
  });

  it("registra quem alterou", async () => {
    const id = await create();
    const row = await one(
      db.pool,
      "SELECT actor_user_id::int AS actor, action FROM audit_log WHERE entity_type = 'product' AND entity_id = $1",
      [String(id)],
    );
    expect(row).toEqual({ actor, action: "product_created" });
  });
});

describe("variantes", () => {
  it("inclui, atualiza e cadastra as opções na ordem em que aparecem", async () => {
    const id = await create({ name: "Com Opções" }, "OP-0");
    const standard = (await getAdminProduct(client, id))!.variants[0]!;
    const base = { priceCents: null, active: true };
    await saveVariant(client, actor, id, { ...base, id: standard.id, sku: "OP-AZ", options: { Cor: "Azul" } });
    await saveVariant(client, actor, id, { ...base, sku: "OP-VM", options: { Cor: "Vermelho" }, priceCents: 1500 });

    const product = await getProductBySlug(client, "com-opcoes");
    expect(product?.options).toEqual([{ name: "Cor", values: ["Azul", "Vermelho"] }]);
    expect(product?.variants.map((v) => [v.sku, v.priceCents])).toEqual([
      ["OP-AZ", null],
      ["OP-VM", 1500],
    ]);
  });

  it("recusa opção repetida, SKU repetido e variante de outro produto", async () => {
    const id = await create({}, "RP-1");
    const other = await create({}, "RP-2");
    const foreign = (await getAdminProduct(client, other))!.variants[0]!;
    const base = { priceCents: null, active: true, options: {} };
    await expect(saveVariant(client, actor, id, { ...base, sku: "RP-3" })).rejects.toThrow("opções");
    await expect(saveVariant(client, actor, id, { ...base, sku: "RP-2", options: { A: "1" } })).rejects.toThrow("SKU");
    await expect(saveVariant(client, actor, id, { ...base, id: foreign.id, sku: "RP-4" })).rejects.toThrow(
      "não encontrad",
    );
  });
});

describe("categorias", () => {
  it("renomeia, oculta e só apaga a que está vazia", async () => {
    const id = await createCategory(client, actor, { name: "Temporária" });
    await updateCategory(client, actor, id, { name: "Nova", position: 3, active: false });
    expect((await listAllCategories(client)).find((c) => c.id === id)).toMatchObject({
      name: "Nova",
      slug: "temporaria",
      active: false,
      productCount: 0,
    });
    await deleteCategory(client, actor, id);
    await expect(deleteCategory(client, actor, categoryId)).rejects.toThrow("produtos");
  });
});

describe("cupons (AdminCupomControllerTest)", () => {
  const coupon = {
    code: " promo ",
    type: "percent" as const,
    value: 1000,
    minOrderCents: null,
    usageLimit: null,
    validUntil: null,
  };

  it("cria com o código normalizado e desativa", async () => {
    const id = await createCoupon(client, actor, coupon);
    await setCouponActive(client, actor, id, false);
    expect(await listCoupons(client)).toMatchObject([{ code: "PROMO", percentBps: 1000, active: false }]);
  });

  it("recusa código repetido e valor inválido", async () => {
    await expect(createCoupon(client, actor, coupon)).rejects.toThrow("código");
    await expect(createCoupon(client, actor, { ...coupon, code: "x", value: 10001 })).rejects.toThrow("valor");
    await expect(createCoupon(client, actor, { ...coupon, code: "  " })).rejects.toThrow("código");
  });
});

describe("pedidos e resumo", () => {
  it("lista só pedidos de verdade, com filtro por status e busca", async () => {
    await db.pool.query(
      `INSERT INTO orders (guest_token, status, customer_name, customer_email, subtotal_cents, total_cents) VALUES
        (gen_random_uuid(), 'cart', 'Carrinho', 'c@example.test', 0, 0),
        (gen_random_uuid(), 'paid', 'Ana Paga', 'ana@example.test', 100, 100),
        (gen_random_uuid(), 'pending', 'Bia', 'bia@example.test', 200, 200)`,
    );
    expect((await listAdminOrders(client, {})).items.map((o) => o.customerName)).toEqual(["Bia", "Ana Paga"]);
    expect((await listAdminOrders(client, { status: "paid" })).total).toBe(1);
    expect((await listAdminOrders(client, { search: "ANA@" })).items[0]?.customerName).toBe("Ana Paga");
    expect(await dashboardCounts(client)).toMatchObject({ toShip: 1, awaitingPayment: 1 });
  });
});
