/** Pós-venda: avaliações, trocas, reembolsos e envios. */
import { sql } from "drizzle-orm";
import { check, index, integer, pgEnum, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, ref, timestamps } from "./_shared";
import { products } from "./catalog";
import { orders, payments } from "./orders";

export const reviewStatus = pgEnum("review_status", ["pending", "approved", "rejected"]);
export const returnKind = pgEnum("return_kind", ["return", "exchange"]);
export const returnStatus = pgEnum("return_status", ["requested", "approved", "rejected", "received", "finished"]);
export const refundStatus = pgEnum("refund_status", ["requested", "done", "failed"]);

export const productReviews = pgTable(
  "product_reviews",
  {
    id: id(),
    productId: ref().notNull().references(() => products.id, { onDelete: "cascade" }),
    orderId: ref().notNull().references(() => orders.id, { onDelete: "cascade" }),
    /** Primeiro nome e inicial: é o que aparece na loja. */
    authorName: text().notNull(),
    rating: integer().notNull(),
    comment: text(),
    status: reviewStatus().notNull().default("pending"),
    ...timestamps,
  },
  (t) => [
    unique("product_reviews_order_product_unique").on(t.orderId, t.productId),
    index("product_reviews_product_idx").on(t.productId, t.status),
    check("product_reviews_rating_range", sql`${t.rating} BETWEEN 1 AND 5`),
  ],
);

export const returnRequests = pgTable(
  "return_requests",
  {
    id: id(),
    orderId: ref().notNull().references(() => orders.id, { onDelete: "cascade" }),
    kind: returnKind().notNull(),
    reason: text().notNull(),
    status: returnStatus().notNull().default("requested"),
    /** Recado da loja ao cliente. */
    storeNote: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("return_requests_one_open_per_order")
      .on(t.orderId)
      .where(sql`${t.status} IN ('requested', 'approved', 'received')`),
    index("return_requests_order_idx").on(t.orderId),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    orderId: ref().notNull().references(() => orders.id, { onDelete: "restrict" }),
    paymentId: ref().notNull().references(() => payments.id, { onDelete: "restrict" }),
    amountCents: integer().notNull(),
    status: refundStatus().notNull().default("requested"),
    /** Enviada ao gateway para não estornar duas vezes. */
    idempotencyKey: uuid().notNull().unique(),
    actorUserId: ref(),
    ...timestamps,
  },
  (t) => [index("refunds_payment_idx").on(t.paymentId), check("refunds_amount_positive", sql`${t.amountCents} > 0`)],
);

export const shipments = pgTable("shipments", {
  id: id(),
  orderId: ref().notNull().unique().references(() => orders.id, { onDelete: "cascade" }),
  serviceId: integer().notNull(),
  /** Id do envio na transportadora; vazio enquanto está sendo criado. */
  providerId: text(),
  status: text().notNull().default("pending"),
  tracking: text(),
  ...timestamps,
});
