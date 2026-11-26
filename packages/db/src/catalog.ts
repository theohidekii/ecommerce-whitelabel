import type { CatalogQuery, CatalogSort, CutRules } from "@skale/core";
import { and, asc, count, desc, eq, inArray, isNotNull, max, ne, sql, type SQL } from "drizzle-orm";
import { integer, pgView } from "drizzle-orm/pg-core";
import {
  categories,
  productImages,
  productOptionGroups,
  productOptionValues,
  products,
  productVariantImages,
  productVariants,
} from "../schema";
import type { Db } from "./client";

/** Visão criada na migration de regras (ledger menos reservas ativas). */
const variantAvailability = pgView("variant_availability", {
  variantId: integer("variant_id").notNull(),
  availableCm: integer("available_cm").notNull(),
  largestPieceCm: integer("largest_piece_cm").notNull(),
}).existing();

export const CATALOG_PAGE_SIZE = 12;

/**
 * Preço e estoque de cada produto, considerando só variantes ativas. Quem não
 * tem nenhuma não aparece na loja.
 */
function offers(db: Db, cut: CutRules) {
  const price = sql`coalesce(${productVariants.pricePerMeterCents}, ${products.pricePerMeterCents})`;
  return db
    .select({
      productId: productVariants.productId,
      minPrice: sql<number>`min(${price})`.mapWith(Number).as("min_price"),
      maxPrice: sql<number>`max(${price})`.mapWith(Number).as("max_price"),
      inStock: sql<boolean>`bool_or(${variantAvailability.largestPieceCm} >= coalesce(${products.minCutCm}, ${cut.minCm}::integer))`.as(
        "in_stock",
      ),
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(variantAvailability, eq(variantAvailability.variantId, productVariants.id))
    .where(eq(productVariants.active, true))
    .groupBy(productVariants.productId)
    .as("offers");
}

type Offers = ReturnType<typeof offers>;

const visible = () => and(eq(products.active, true), eq(categories.active, true));

function selectCards(db: Db, offer: Offers) {
  return db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      categoryName: categories.name,
      priceCents: offer.minPrice,
      maxPriceCents: offer.maxPrice,
      compareAtPriceCents: products.compareAtPricePerMeterCents,
      coverKey: productImages.storageKey,
      coverAlt: productImages.altText,
      inStock: offer.inStock,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(offer, eq(offer.productId, products.id))
    .leftJoin(productImages, and(eq(productImages.productId, products.id), eq(productImages.isCover, true)))
    .$dynamic();
}

type CardRow = Awaited<ReturnType<typeof selectCards>>[number];

function toCard({ maxPriceCents, compareAtPriceCents, ...row }: CardRow) {
  return {
    ...row,
    /** Há variantes com preços diferentes ("a partir de"). */
    variesByVariant: maxPriceCents !== row.priceCents,
    compareAtPriceCents:
      compareAtPriceCents !== null && compareAtPriceCents > row.priceCents ? compareAtPriceCents : null,
  };
}

export type ProductCard = ReturnType<typeof toCard>;

/** Minúsculas e sem acentos, para "algodao" achar "Algodão". */
const fold = (value: SQL | typeof products.name) =>
  sql`translate(lower(${value}), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')`;

function sortOrder(sort: CatalogSort, offer: Offers): SQL[] {
  const bySort: Record<CatalogSort, SQL[]> = {
    name: [],
    price_asc: [asc(offer.minPrice)],
    price_desc: [desc(offer.minPrice)],
    featured: [desc(products.featured)],
    newest: [desc(products.createdAt)],
    sale: [desc(isNotNull(products.compareAtPricePerMeterCents)), asc(offer.minPrice)],
  };
  return [...bySort[sort], asc(products.name), asc(products.id)];
}

export async function searchProducts(db: Db, query: CatalogQuery, cut: CutRules, pageSize = CATALOG_PAGE_SIZE) {
  const offer = offers(db, cut);
  const pattern = query.search === null ? null : `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
  const where = and(
    visible(),
    query.categories.length > 0 ? inArray(categories.slug, query.categories) : undefined,
    pattern === null ? undefined : sql`${fold(products.name)} like ${fold(sql`${pattern}::text`)}`,
    query.minPriceCents === null ? undefined : sql`${offer.minPrice} >= ${query.minPriceCents}`,
    query.maxPriceCents === null ? undefined : sql`${offer.minPrice} <= ${query.maxPriceCents}`,
    query.onSale ? isNotNull(products.compareAtPricePerMeterCents) : undefined,
    query.inStock ? sql`${offer.inStock}` : undefined,
    query.featured ? eq(products.featured, true) : undefined,
  );

  const [counted] = await db
    .select({ total: count() })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(offer, eq(offer.productId, products.id))
    .where(where);
  const total = counted?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(query.page, pageCount);

  const rows = await selectCards(db, offer)
    .where(where)
    .orderBy(...sortOrder(query.sort, offer))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return { items: rows.map(toCard), total, page, pageCount };
}

/** Produtos em destaque; sem nenhum, os mais novos. */
export async function listFeaturedProducts(db: Db, cut: CutRules, limit: number) {
  const offer = offers(db, cut);
  const featured = await selectCards(db, offer)
    .where(and(visible(), eq(products.featured, true)))
    .orderBy(asc(products.name), asc(products.id))
    .limit(limit);
  if (featured.length > 0) return featured.map(toCard);

  const newest = await selectCards(db, offer)
    .where(visible())
    .orderBy(desc(products.createdAt), desc(products.id))
    .limit(limit);
  return newest.map(toCard);
}

export async function listRelatedProducts(
  db: Db,
  product: { id: number; categoryId: number },
  cut: CutRules,
  limit = 4,
) {
  const offer = offers(db, cut);
  const rows = await selectCards(db, offer)
    .where(and(visible(), eq(products.categoryId, product.categoryId), ne(products.id, product.id)))
    .orderBy(desc(products.featured), asc(products.name), asc(products.id))
    .limit(limit);
  return rows.map(toCard);
}

/** Categorias que têm ao menos um produto visível. */
export function listCategories(db: Db) {
  const sellable = db
    .selectDistinct({ productId: productVariants.productId })
    .from(productVariants)
    .where(eq(productVariants.active, true))
    .as("sellable");

  return db
    .select({ slug: categories.slug, name: categories.name, productCount: count() })
    .from(categories)
    .innerJoin(products, eq(products.categoryId, categories.id))
    .innerJoin(sellable, eq(sellable.productId, products.id))
    .where(visible())
    .groupBy(categories.id)
    .orderBy(asc(categories.position), asc(categories.name));
}

/** Produto visível com tudo que a página precisa, ou nulo. */
export async function getProductBySlug(db: Db, slug: string) {
  const [found] = await db
    .select({ product: products, category: { slug: categories.slug, name: categories.name } })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(visible(), eq(products.slug, slug)));
  if (!found) return null;
  const productId = found.product.id;

  const [images, optionRows, variants, variantImages] = await Promise.all([
    db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, productId))
      .orderBy(asc(productImages.position), asc(productImages.id)),
    db
      .select({ name: productOptionGroups.name, value: productOptionValues.value })
      .from(productOptionGroups)
      .innerJoin(productOptionValues, eq(productOptionValues.groupId, productOptionGroups.id))
      .where(eq(productOptionGroups.productId, productId))
      .orderBy(
        asc(productOptionGroups.position),
        asc(productOptionGroups.id),
        asc(productOptionValues.position),
        asc(productOptionValues.id),
      ),
    db
      .select({
        id: productVariants.id,
        sku: productVariants.sku,
        optionValues: productVariants.optionValues,
        pricePerMeterCents: productVariants.pricePerMeterCents,
        description: productVariants.description,
        specs: productVariants.specs,
        availableCm: variantAvailability.availableCm,
        largestPieceCm: variantAvailability.largestPieceCm,
      })
      .from(productVariants)
      .innerJoin(variantAvailability, eq(variantAvailability.variantId, productVariants.id))
      .where(and(eq(productVariants.productId, productId), eq(productVariants.active, true)))
      .orderBy(asc(productVariants.id)),
    db
      .select({ variantId: productVariantImages.variantId, imageId: productVariantImages.imageId })
      .from(productVariantImages)
      .where(eq(productVariantImages.productId, productId)),
  ]);
  if (variants.length === 0) return null;

  const options = new Map<string, string[]>();
  for (const { name, value } of optionRows) options.set(name, [...(options.get(name) ?? []), value]);

  // Na ordem em que as opções foram cadastradas (primeiro grupo, depois o seguinte).
  const optionRank = (values: Record<string, string>) =>
    [...options].map(([name, list]) => list.indexOf(values[name] ?? ""));
  const byOptions = (a: Record<string, string>, b: Record<string, string>) => {
    const other = optionRank(b);
    const difference = optionRank(a).map((rank, i) => rank - (other[i] ?? 0));
    return difference.find((value) => value !== 0) ?? 0;
  };
  // A ordenação é estável: empates continuam na ordem de id.
  variants.sort((a, b) => byOptions(a.optionValues, b.optionValues));

  return {
    ...found.product,
    category: found.category,
    images,
    options: [...options].map(([name, values]) => ({ name, values })),
    variants: variants.map((variant) => ({
      ...variant,
      imageIds: variantImages.filter((link) => link.variantId === variant.id).map((link) => link.imageId),
    })),
  };
}

export type ProductDetails = NonNullable<Awaited<ReturnType<typeof getProductBySlug>>>;

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Alterações nas imagens de um produto acontecem uma de cada vez. */
function withProductLock<T>(db: Db, productId: number, run: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for("update");
    return run(tx);
  });
}

const ofProduct = (productId: number, imageId: number) =>
  and(eq(productImages.id, imageId), eq(productImages.productId, productId));

export function addProductImage(
  db: Db,
  image: { productId: number; storageKey: string; altText: string | null },
) {
  return withProductLock(db, image.productId, async (tx) => {
    const same = eq(productImages.productId, image.productId);
    const [last] = await tx.select({ position: max(productImages.position) }).from(productImages).where(same);
    const [cover] = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(and(same, eq(productImages.isCover, true)));
    const [created] = await tx
      .insert(productImages)
      .values({ ...image, position: (last?.position ?? -1) + 1, isCover: !cover })
      .returning();
    return created!;
  });
}

/** `imageIds` precisa listar todas as imagens do produto, cada uma uma vez. */
export function reorderProductImages(db: Db, productId: number, imageIds: number[]) {
  return withProductLock(db, productId, async (tx) => {
    const current = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(eq(productImages.productId, productId));
    const wanted = new Set(imageIds);
    if (
      wanted.size !== imageIds.length ||
      wanted.size !== current.length ||
      !current.every((image) => wanted.has(image.id))
    ) {
      throw new Error("A nova ordem precisa listar todas as imagens do produto, sem repetir");
    }
    for (const [position, id] of imageIds.entries()) {
      await tx.update(productImages).set({ position }).where(ofProduct(productId, id));
    }
  });
}

export function setCoverImage(db: Db, productId: number, imageId: number) {
  return withProductLock(db, productId, async (tx) => {
    const [image] = await tx.select({ id: productImages.id }).from(productImages).where(ofProduct(productId, imageId));
    if (!image) return false;
    await tx.update(productImages).set({ isCover: false }).where(eq(productImages.productId, productId));
    await tx.update(productImages).set({ isCover: true }).where(ofProduct(productId, imageId));
    return true;
  });
}

/** Devolve a chave do arquivo para apagar do armazenamento, ou nulo se não existir. */
export function removeProductImage(db: Db, productId: number, imageId: number) {
  return withProductLock(db, productId, async (tx) => {
    const [removed] = await tx.delete(productImages).where(ofProduct(productId, imageId)).returning();
    if (!removed) return null;
    if (removed.isCover) {
      const [next] = await tx
        .select({ id: productImages.id })
        .from(productImages)
        .where(eq(productImages.productId, productId))
        .orderBy(asc(productImages.position), asc(productImages.id))
        .limit(1);
      if (next) await tx.update(productImages).set({ isCover: true }).where(eq(productImages.id, next.id));
    }
    return removed.storageKey;
  });
}

export async function findProductId(db: Db, slug: string) {
  const [row] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug));
  return row?.id ?? null;
}
