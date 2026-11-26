import { sql } from "drizzle-orm";
import { char, check, foreignKey, index, integer, jsonb, pgEnum, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, instant, ref, timestamps } from "./_shared";
import { productVariants, products } from "./catalog";
import { coupons } from "./coupons";
import { addresses, users } from "./users";

export const orderStatus = pgEnum("order_status", [
  "cart",
  "pending",
  "processing",
  "paid",
  "shipped",
  "delivered",
  "canceled",
]);
export const checkoutMode = pgEnum("checkout_mode", ["guest", "authenticated"]);
export const paymentMethod = pgEnum("payment_method", ["pix", "card", "boleto"]);
export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "failed", "refunded"]);

export type ShippingAddress = {
  zipCode: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  state: string;
  country: string;
};

export const orders = pgTable(
  "orders",
  {
    id: id(),
    userId: ref().references(() => users.id, { onDelete: "restrict" }),
    status: orderStatus().notNull().default("cart"),
    checkoutMode: checkoutMode().notNull().default("guest"),
    /** Dá acesso ao pedido de convidado. */
    guestToken: uuid().unique(),

    customerName: text(),
    customerEmail: text(),
    customerPhone: text(),
    customerCpf: char({ length: 11 }),

    addressId: ref().references(() => addresses.id, { onDelete: "set null" }),
    /** Cópia do endereço no momento da compra. */
    shippingAddress: jsonb().$type<ShippingAddress>(),

    subtotalCents: integer().notNull().default(0),
    couponDiscountCents: integer().notNull().default(0),
    pixDiscountCents: integer().notNull().default(0),
    /** Acréscimo no cartão; zero se a loja não cobra. */
    cardSurchargeCents: integer().notNull().default(0),
    shippingCents: integer().notNull().default(0),
    totalCents: integer().notNull().default(0),

    couponId: ref().references(() => coupons.id, { onDelete: "set null" }),
    couponCode: text(),

    shippingMethod: text(),
    shippingQuote: jsonb(),
    /** Visitante no Google Analytics, só com consentimento: liga a compra paga à visita. */
    analyticsClientId: text(),
    trackingCode: text(),

    paidAt: instant(),
    shippedAt: instant(),
    deliveredAt: instant(),
    canceledAt: instant(),
    ...timestamps,
  },
  (t) => [
    index("orders_user_id_idx").on(t.userId),
    index("orders_status_created_at_idx").on(t.status, t.createdAt),
    index("orders_customer_email_idx").on(t.customerEmail),
    uniqueIndex("orders_one_cart_per_user").on(t.userId).where(sql`${t.status} = 'cart'`),
    check("orders_has_owner", sql`${t.userId} IS NOT NULL OR ${t.guestToken} IS NOT NULL`),
    check(
      "orders_amounts_positive",
      sql`${t.subtotalCents} >= 0 AND ${t.couponDiscountCents} >= 0 AND ${t.pixDiscountCents} >= 0 AND ${t.cardSurchargeCents} >= 0 AND ${t.shippingCents} >= 0`,
    ),
    check("orders_discount_within_subtotal", sql`${t.couponDiscountCents} + ${t.pixDiscountCents} <= ${t.subtotalCents}`),
    check(
      "orders_total_consistent",
      sql`${t.totalCents} = ${t.subtotalCents} - ${t.couponDiscountCents} - ${t.pixDiscountCents} + ${t.cardSurchargeCents} + ${t.shippingCents}`,
    ),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: ref().notNull().references(() => orders.id, { onDelete: "cascade" }),
    productId: ref().notNull().references(() => products.id, { onDelete: "restrict" }),
    variantId: ref().notNull(),
    /** Em unidades de estoque. */
    quantity: integer().notNull(),
    /** Preço por unidade de venda no momento da compra. */
    unitPriceCents: integer().notNull(),
    /** Cópia da escala do produto; vazia na inclusão = preenchida por trigger. */
    unitScale: integer().notNull(),
    /** Calculado pelo banco, arredondando meio centavo para cima. */
    totalCents: integer()
      .notNull()
      .generatedAlwaysAs(sql`(("unit_price_cents"::bigint * "quantity" + "unit_scale" / 2) / "unit_scale")::integer`),
    /** Nome do produto e opções no momento da compra. */
    snapshot: jsonb()
      .$type<{ productName: string; sku: string; options: Record<string, string>; unitSymbol?: string }>()
      .notNull(),
    ...timestamps,
  },
  (t) => [
    unique("order_items_order_variant_unique").on(t.orderId, t.variantId),
    index("order_items_variant_id_idx").on(t.variantId),
    index("order_items_product_id_idx").on(t.productId),
    foreignKey({
      name: "order_items_variant_fk",
      columns: [t.variantId, t.productId],
      foreignColumns: [productVariants.id, productVariants.productId],
    }).onDelete("restrict"),
    check("order_items_quantity_positive", sql`${t.quantity} > 0`),
    check("order_items_scale_positive", sql`${t.unitScale} > 0`),
    check("order_items_price_positive", sql`${t.unitPriceCents} > 0`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    orderId: ref().notNull().references(() => orders.id, { onDelete: "restrict" }),
    provider: text().notNull().default("mercado_pago"),
    method: paymentMethod().notNull(),
    status: paymentStatus().notNull().default("pending"),
    amountCents: integer().notNull(),
    installments: integer().notNull().default(1),
    /** Enviada ao gateway para não cobrar duas vezes. */
    idempotencyKey: uuid().notNull().unique(),
    providerPaymentId: text(),
    providerStatus: text(),
    providerStatusDetail: text(),
    externalReference: text(),
    payload: jsonb(),
    paidAt: instant(),
    ...timestamps,
  },
  (t) => [
    index("payments_order_id_idx").on(t.orderId),
    uniqueIndex("payments_provider_payment_unique")
      .on(t.provider, t.providerPaymentId)
      .where(sql`${t.providerPaymentId} IS NOT NULL`),
    check("payments_amount_positive", sql`${t.amountCents} > 0`),
    check("payments_installments_positive", sql`${t.installments} >= 1`),
  ],
);

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: id(),
    couponId: ref().notNull().references(() => coupons.id, { onDelete: "restrict" }),
    orderId: ref().notNull().references(() => orders.id, { onDelete: "cascade" }),
    userId: ref().references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    unique("coupon_redemptions_coupon_order_unique").on(t.couponId, t.orderId),
    index("coupon_redemptions_coupon_user_idx").on(t.couponId, t.userId),
    index("coupon_redemptions_order_id_idx").on(t.orderId),
  ],
);
