import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { id, ref, timestamps } from "./_shared";
import { users } from "./users";

export const categories = pgTable("categories", {
  id: id(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  position: integer().notNull().default(0),
  active: boolean().notNull().default(true),
  ...timestamps,
});

export const products = pgTable(
  "products",
  {
    id: id(),
    categoryId: ref().notNull().references(() => categories.id, { onDelete: "restrict" }),
    name: text().notNull(),
    slug: text().notNull().unique(),
    brand: text(),
    shortDescription: text(),
    description: text().notNull().default(""),
    specs: jsonb().$type<Record<string, string>>(),
    tags: text().array().notNull().default(sql`'{}'::text[]`),

    // Preço por metro, em centavos
    priceCents: integer().notNull(),
    /** Preço "de" (riscado). Há promoção quando preenchido. */
    compareAtPriceCents: integer(),
    /** Em pontos-base (500 = 5%). Nulo = usa a configuração da loja. */
    pixDiscountBps: integer(),

    /**
     * Unidade de venda. O preço vale para `unitScale` unidades de estoque
     * (ex.: "m" com escala 100 = estoque em centímetros, preço por metro).
     * Vazios na inclusão = padrão da loja (`stock.unit`), preenchido por trigger.
     */
    unitSymbol: text().notNull(),
    unitScale: integer().notNull(),
    /** Quantidade mínima e passo, em unidades de estoque. */
    minQuantity: integer().notNull(),
    quantityStep: integer().notNull(),
    /** true = a quantidade de um item sai de um único lote (ex.: corte de um rolo). */
    singleLot: boolean().notNull(),

    // Frete: peso e pacote por unidade de venda
    weightGramsPerUnit: integer().notNull(),
    packageLengthCm: integer("package_length_cm").notNull(),
    packageWidthCm: integer("package_width_cm").notNull(),
    packageHeightMmPerUnit: integer().notNull(),

    featured: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("products_category_id_idx").on(t.categoryId),
    index("products_active_featured_idx").on(t.active, t.featured),
    check("products_price_positive", sql`${t.priceCents} > 0`),
    check("products_compare_at_above_price", sql`${t.compareAtPriceCents} > ${t.priceCents}`),
    check("products_pix_discount_range", sql`${t.pixDiscountBps} BETWEEN 0 AND 10000`),
    check(
      "products_unit_positive",
      sql`${t.unitScale} > 0 AND ${t.minQuantity} > 0 AND ${t.quantityStep} > 0`,
    ),
    check(
      "products_shipping_positive",
      sql`${t.weightGramsPerUnit} > 0 AND ${t.packageLengthCm} > 0 AND ${t.packageWidthCm} > 0 AND ${t.packageHeightMmPerUnit} > 0`,
    ),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: id(),
    productId: ref().notNull().references(() => products.id, { onDelete: "cascade" }),
    /** Chave do objeto no R2. */
    storageKey: text().notNull(),
    altText: text(),
    position: integer().notNull().default(0),
    isCover: boolean().notNull().default(false),
    ...timestamps,
  },
  (t) => [
    unique("product_images_id_product_unique").on(t.id, t.productId),
    index("product_images_product_position_idx").on(t.productId, t.position),
    uniqueIndex("product_images_one_cover").on(t.productId).where(sql`${t.isCover}`),
  ],
);

export const productOptionGroups = pgTable(
  "product_option_groups",
  {
    id: id(),
    productId: ref().notNull().references(() => products.id, { onDelete: "cascade" }),
    name: text().notNull(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [unique("product_option_groups_product_name_unique").on(t.productId, t.name)],
);

export const productOptionValues = pgTable(
  "product_option_values",
  {
    id: id(),
    groupId: ref().notNull().references(() => productOptionGroups.id, { onDelete: "cascade" }),
    value: text().notNull(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [unique("product_option_values_group_value_unique").on(t.groupId, t.value)],
);

/**
 * Unidade vendável: todo produto tem ao menos uma variante (a padrão usa `{}`).
 * Estoque e carrinho apontam sempre para a variante.
 */
export const productVariants = pgTable(
  "product_variants",
  {
    id: id(),
    productId: ref().notNull().references(() => products.id, { onDelete: "cascade" }),
    sku: text().notNull().unique(),
    /** Ex.: { "Cor": "Azul" } */
    optionValues: jsonb().$type<Record<string, string>>().notNull().default({}),
    /** Nulo = herda o preço do produto. */
    priceCents: integer(),
    description: text(),
    specs: jsonb().$type<Record<string, string>>(),
    active: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [
    unique("product_variants_id_product_unique").on(t.id, t.productId),
    unique("product_variants_product_options_unique").on(t.productId, t.optionValues),
    check("product_variants_price_positive", sql`${t.priceCents} > 0`),
  ],
);

/** As chaves compostas garantem que variante e imagem são do mesmo produto. */
export const productVariantImages = pgTable(
  "product_variant_images",
  {
    id: id(),
    productId: ref().notNull(),
    variantId: ref().notNull(),
    imageId: ref().notNull(),
    ...timestamps,
  },
  (t) => [
    unique("product_variant_images_variant_image_unique").on(t.variantId, t.imageId),
    index("product_variant_images_image_id_idx").on(t.imageId),
    foreignKey({
      name: "product_variant_images_variant_fk",
      columns: [t.variantId, t.productId],
      foreignColumns: [productVariants.id, productVariants.productId],
    }).onDelete("cascade"),
    foreignKey({
      name: "product_variant_images_image_fk",
      columns: [t.imageId, t.productId],
      foreignColumns: [productImages.id, productImages.productId],
    }).onDelete("cascade"),
  ],
);

export const favorites = pgTable(
  "favorites",
  {
    id: id(),
    userId: ref().notNull().references(() => users.id, { onDelete: "cascade" }),
    productId: ref().notNull().references(() => products.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [
    unique("favorites_user_product_unique").on(t.userId, t.productId),
    index("favorites_product_id_idx").on(t.productId),
  ],
);
