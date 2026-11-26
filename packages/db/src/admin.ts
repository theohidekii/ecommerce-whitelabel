/**
 * Operações do painel. Quem chama já conferiu a permissão; cada alteração fica
 * registrada com o autor.
 */
import { normalizeCouponCode, slugify, type OrderStatus } from "@skale/core";
import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { integer, pgView } from "drizzle-orm/pg-core";
import {
  auditLog,
  categories,
  coupons,
  orders,
  productImages,
  productOptionGroups,
  productOptionValues,
  products,
  productVariants,
} from "../schema";
import type { Transaction } from "./cart";
import type { Db } from "./client";

const variantAvailability = pgView("variant_availability", {
  variantId: integer("variant_id").notNull(),
  available: integer().notNull(),
}).existing();

export class AdminError extends Error {
  override name = "AdminError";
}

const messages: Record<string, string> = {
  products_price_positive: "O preço precisa ser maior que zero.",
  products_compare_at_above_price: 'O preço "de" precisa ser maior que o preço atual.',
  products_pix_discount_range: "O desconto no PIX vai de 0% a 100%.",
  products_unit_positive: "Unidade, mínimo e passo precisam ser maiores que zero.",
  products_shipping_positive: "Peso e medidas do pacote precisam ser maiores que zero.",
  products_category_id_categories_id_fk: "Categoria não encontrada.",
  product_variants_sku_unique: "Já existe uma variante com este SKU.",
  product_variants_product_options_unique: "Este produto já tem uma variante com essas opções.",
  product_variants_price_positive: "O preço precisa ser maior que zero.",
  coupons_code_unique: "Já existe um cupom com este código.",
  coupons_value_matches_type: "Confira o valor do cupom.",
  coupons_usage_positive: "O limite de usos precisa ser maior que zero.",
  coupons_min_order_positive: "O pedido mínimo não pode ser negativo.",
};

/** Roda a alteração e troca violações conhecidas do banco por mensagens. */
async function change<T>(db: Db, run: (tx: Transaction) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(run);
  } catch (error) {
    const source = error instanceof Error && error.cause ? error.cause : error;
    const constraint = (source as { constraint?: string } | undefined)?.constraint;
    const message = constraint ? messages[constraint] : undefined;
    if (message) throw new AdminError(message);
    throw error;
  }
}

const audit = (tx: Transaction, actorUserId: number, action: string, entityType: string, id: number, data?: unknown) =>
  tx.insert(auditLog).values({ actorUserId, action, entityType, entityId: String(id), data });

/** "nome", "nome-2", "nome-3"... conforme o que já existir. */
async function freeSlug(tx: Transaction, table: typeof products | typeof categories, name: string) {
  const base = slugify(name);
  const taken = new Set(
    (
      await tx
        .select({ slug: table.slug })
        .from(table)
        .where(sql`${table.slug} = ${base} or ${table.slug} like ${`${base}-%`}`)
    ).map((row) => row.slug),
  );
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

// ---------------------------------------------------------------- categorias

export function listAllCategories(db: Db) {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      position: categories.position,
      active: categories.active,
      productCount: count(products.id),
    })
    .from(categories)
    .leftJoin(products, eq(products.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.position), asc(categories.name));
}

export function createCategory(db: Db, actor: number, input: { name: string }) {
  return change(db, async (tx) => {
    const name = input.name.trim();
    if (!name) throw new AdminError("Informe o nome.");
    const [row] = await tx
      .insert(categories)
      .values({ name, slug: await freeSlug(tx, categories, name) })
      .returning({ id: categories.id });
    await audit(tx, actor, "category_created", "category", row!.id, { name });
    return row!.id;
  });
}

export function updateCategory(
  db: Db,
  actor: number,
  id: number,
  input: { name: string; position: number; active: boolean },
) {
  return change(db, async (tx) => {
    if (!input.name.trim()) throw new AdminError("Informe o nome.");
    // O endereço não muda: links já divulgados continuam funcionando.
    await tx
      .update(categories)
      .set({ ...input, name: input.name.trim() })
      .where(eq(categories.id, id));
    await audit(tx, actor, "category_updated", "category", id, input);
  });
}

export function deleteCategory(db: Db, actor: number, id: number) {
  return change(db, async (tx) => {
    const [used] = await tx.select({ id: products.id }).from(products).where(eq(products.categoryId, id)).limit(1);
    if (used) throw new AdminError("A categoria tem produtos. Mova-os ou apenas oculte a categoria.");
    await tx.delete(categories).where(eq(categories.id, id));
    await audit(tx, actor, "category_deleted", "category", id);
  });
}

// ---------------------------------------------------------------- produtos

export type ProductInput = {
  categoryId: number;
  name: string;
  shortDescription: string | null;
  description: string;
  brand: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  pixDiscountBps: number | null;
  specs: Record<string, string>;
  featured: boolean;
  active: boolean;
  minQuantity: number;
  quantityStep: number;
  singleLot: boolean;
  weightGramsPerUnit: number;
  packageLengthCm: number;
  packageWidthCm: number;
  packageHeightMmPerUnit: number;
};

export function createProduct(
  db: Db,
  actor: number,
  input: ProductInput,
  /** A unidade é escolhida na criação: a escala não muda depois que há estoque. */
  first: { unit: { symbol: string; scale: number }; sku: string },
) {
  return change(db, async (tx) => {
    const name = input.name.trim();
    const sku = first.sku.trim();
    if (!name || !sku) throw new AdminError("Informe o nome e o SKU.");
    const [row] = await tx
      .insert(products)
      .values({
        ...input,
        name,
        slug: await freeSlug(tx, products, name),
        unitSymbol: first.unit.symbol,
        unitScale: first.unit.scale,
      })
      .returning({ id: products.id });
    await tx.insert(productVariants).values({ productId: row!.id, sku });
    await audit(tx, actor, "product_created", "product", row!.id, { name, sku });
    return row!.id;
  });
}

export function updateProduct(db: Db, actor: number, id: number, input: ProductInput) {
  return change(db, async (tx) => {
    if (!input.name.trim()) throw new AdminError("Informe o nome.");
    const updated = await tx
      .update(products)
      .set({ ...input, name: input.name.trim() })
      .where(eq(products.id, id))
      .returning({ id: products.id });
    if (updated.length === 0) throw new AdminError("Produto não encontrado.");
    await audit(tx, actor, "product_updated", "product", id, { priceCents: input.priceCents, active: input.active });
  });
}

export function listAdminProducts(db: Db, filter: { search?: string; limit?: number }) {
  const search = filter.search?.trim();
  const pattern = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : null;
  const stock = db
    .select({
      productId: productVariants.productId,
      available: sql<number>`sum(${variantAvailability.available})`.mapWith(Number).as("available"),
      skus: sql<string>`string_agg(${productVariants.sku}, ' ')`.as("skus"),
    })
    .from(productVariants)
    .innerJoin(variantAvailability, eq(variantAvailability.variantId, productVariants.id))
    .groupBy(productVariants.productId)
    .as("stock");

  return db
    .select({
      id: products.id,
      name: products.name,
      categoryName: categories.name,
      priceCents: products.priceCents,
      unitSymbol: products.unitSymbol,
      unitScale: products.unitScale,
      active: products.active,
      featured: products.featured,
      available: stock.available,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(stock, eq(stock.productId, products.id))
    .where(pattern ? sql`${products.name} ilike ${pattern} or ${stock.skus} ilike ${pattern}` : undefined)
    .orderBy(asc(products.name), asc(products.id))
    .limit(filter.limit ?? 200);
}

export async function getAdminProduct(db: Db, id: number) {
  const [product] = await db.select().from(products).where(eq(products.id, id));
  if (!product) return null;
  const [variants, images] = await Promise.all([
    db.select().from(productVariants).where(eq(productVariants.productId, id)).orderBy(asc(productVariants.id)),
    db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, id))
      .orderBy(asc(productImages.position), asc(productImages.id)),
  ]);
  return { ...product, variants, images };
}

/** Cria grupos e valores que ainda não existem, para a loja ordenar as opções. */
async function registerOptions(tx: Transaction, productId: number, options: Record<string, string>) {
  for (const [name, value] of Object.entries(options)) {
    const groups = await tx.select().from(productOptionGroups).where(eq(productOptionGroups.productId, productId));
    const group =
      groups.find((g) => g.name === name) ??
      (await tx.insert(productOptionGroups).values({ productId, name, position: groups.length }).returning())[0]!;
    const values = await tx.select().from(productOptionValues).where(eq(productOptionValues.groupId, group.id));
    if (!values.some((v) => v.value === value)) {
      await tx.insert(productOptionValues).values({ groupId: group.id, value, position: values.length });
    }
  }
}

export function saveVariant(
  db: Db,
  actor: number,
  productId: number,
  input: { id?: number; sku: string; options: Record<string, string>; priceCents: number | null; active: boolean },
) {
  return change(db, async (tx) => {
    const sku = input.sku.trim();
    if (!sku) throw new AdminError("Informe o SKU.");
    const values = { sku, optionValues: input.options, priceCents: input.priceCents, active: input.active };
    const [row] = input.id
      ? await tx
          .update(productVariants)
          .set(values)
          .where(and(eq(productVariants.id, input.id), eq(productVariants.productId, productId)))
          .returning({ id: productVariants.id })
      : await tx
          .insert(productVariants)
          .values({ ...values, productId })
          .returning({ id: productVariants.id });
    if (!row) throw new AdminError("Variante não encontrada.");
    await registerOptions(tx, productId, input.options);
    await audit(tx, actor, input.id ? "variant_updated" : "variant_created", "product", productId, values);
    return row.id;
  });
}

// ---------------------------------------------------------------- cupons

export const listCoupons = (db: Db) => db.select().from(coupons).orderBy(desc(coupons.createdAt), desc(coupons.id));

export function createCoupon(
  db: Db,
  actor: number,
  input: {
    code: string;
    type: "percent" | "fixed";
    /** Pontos-base (percentual) ou centavos (fixo). */
    value: number;
    minOrderCents: number | null;
    usageLimit: number | null;
    validUntil: string | null;
  },
) {
  return change(db, async (tx) => {
    const code = normalizeCouponCode(input.code);
    if (!code) throw new AdminError("Informe um código de até 50 caracteres.");
    const { type, value, ...rest } = input;
    const [row] = await tx
      .insert(coupons)
      .values({
        ...rest,
        code,
        type,
        percentBps: type === "percent" ? value : null,
        amountCents: type === "fixed" ? value : null,
      })
      .returning({ id: coupons.id });
    await audit(tx, actor, "coupon_created", "coupon", row!.id, { code, type, value });
    return row!.id;
  });
}

export function setCouponActive(db: Db, actor: number, id: number, active: boolean) {
  return change(db, async (tx) => {
    await tx.update(coupons).set({ active }).where(eq(coupons.id, id));
    await audit(tx, actor, "coupon_updated", "coupon", id, { active });
  });
}

// ---------------------------------------------------------------- pedidos

const PAGE_SIZE = 30;

export async function listAdminOrders(
  db: Db,
  filter: { status?: Exclude<OrderStatus, "cart">; search?: string; page?: number },
) {
  const search = filter.search?.trim();
  const pattern = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : null;
  const where = and(
    ne(orders.status, "cart"),
    filter.status ? eq(orders.status, filter.status) : undefined,
    pattern
      ? sql`(${orders.customerName} ilike ${pattern} or ${orders.customerEmail} ilike ${pattern}
          or ${orders.id}::text = ${search!.replace(/^#/, "")})`
      : undefined,
  );
  const [counted] = await db.select({ total: count() }).from(orders).where(where);
  const items = await db
    .select({
      id: orders.id,
      status: orders.status,
      customerName: orders.customerName,
      totalCents: orders.totalCents,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(where)
    .orderBy(desc(orders.id))
    .limit(PAGE_SIZE)
    .offset((Math.max(1, filter.page ?? 1) - 1) * PAGE_SIZE);
  const total = counted?.total ?? 0;
  return { items, total, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** Alertas registrados num pedido (pago sem estoque, valor divergente...). */
export function listOrderHistory(db: Db, orderId: number) {
  return db
    .select({ id: auditLog.id, action: auditLog.action, data: auditLog.data, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.entityType, "order"), eq(auditLog.entityId, String(orderId))))
    .orderBy(desc(auditLog.id));
}

export const attentionActions = [
  "paid_without_stock",
  "payment_amount_mismatch",
  "payment_needs_attention",
  "payment_refunded",
];

export async function dashboardCounts(db: Db) {
  const result = await db.execute<{ to_ship: number; awaiting: number; attention: number }>(sql`
    select
      (select count(*)::int from orders where status = 'paid') as to_ship,
      (select count(*)::int from orders where status in ('pending', 'processing')) as awaiting,
      (select count(distinct entity_id)::int from audit_log
        where entity_type = 'order' and created_at > now() - interval '30 days'
          and action in (${sql.join(attentionActions.map((action) => sql`${action}`), sql`, `)})) as attention`);
  const row = result.rows[0]!;
  return { toShip: row.to_ship, awaitingPayment: row.awaiting, attention: row.attention };
}
