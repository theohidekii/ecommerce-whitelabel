import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgEnum, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { id, instant, ref, timestamps } from "./_shared";
import { productVariants } from "./catalog";
import { orderItems } from "./orders";
import { users } from "./users";

export const stockEntryType = pgEnum("stock_entry_type", ["receipt", "sale", "return", "adjustment", "loss"]);
/** "Avise-me quando chegar": apagado assim que o aviso entra na fila. */
export const stockAlerts = pgTable(
  "stock_alerts",
  {
    id: id(),
    variantId: ref().notNull().references(() => productVariants.id, { onDelete: "cascade" }),
    email: text().notNull(),
    ...timestamps,
  },
  (t) => [unique("stock_alerts_variant_email_unique").on(t.variantId, t.email), index("stock_alerts_email_idx").on(t.email)],
);

export const reservationStatus = pgEnum("reservation_status", ["active", "consumed", "released", "expired"]);

/** Lote físico (caixa, rolo, remessa). Não tem coluna de saldo: o saldo é a soma do ledger. */
export const stockUnits = pgTable(
  "stock_units",
  {
    id: id(),
    variantId: ref().notNull().references(() => productVariants.id, { onDelete: "restrict" }),
    code: text().notNull().unique(),
    /** Identificação do lote do fornecedor, se houver. */
    lotCode: text(),
    location: text(),
    notes: text(),
    /** false = bloqueado para venda (defeito, conferência). */
    sellable: boolean().notNull().default(true),
    receivedAt: instant().notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("stock_units_variant_lot_code_idx").on(t.variantId, t.lotCode)],
);

export const reservations = pgTable(
  "reservations",
  {
    id: id(),
    stockUnitId: ref().notNull().references(() => stockUnits.id, { onDelete: "restrict" }),
    orderItemId: ref().notNull().references(() => orderItems.id, { onDelete: "cascade" }),
    quantity: integer().notNull(),
    status: reservationStatus().notNull().default("active"),
    expiresAt: instant().notNull(),
    closedAt: instant(),
    ...timestamps,
  },
  (t) => [
    index("reservations_unit_active_idx").on(t.stockUnitId).where(sql`${t.status} = 'active'`),
    index("reservations_expiry_idx").on(t.expiresAt).where(sql`${t.status} = 'active'`),
    index("reservations_order_item_id_idx").on(t.orderItemId),
    uniqueIndex("reservations_one_active_per_item_unit")
      .on(t.orderItemId, t.stockUnitId)
      .where(sql`${t.status} = 'active'`),
    check("reservations_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

/** Somente inclusão: UPDATE, DELETE e TRUNCATE são bloqueados por trigger. */
export const stockLedger = pgTable(
  "stock_ledger",
  {
    id: id(),
    stockUnitId: ref().notNull().references(() => stockUnits.id, { onDelete: "restrict" }),
    entryType: stockEntryType().notNull(),
    /** Com sinal: entrada positiva, saída negativa. */
    quantity: integer().notNull(),
    orderItemId: ref().references(() => orderItems.id, { onDelete: "restrict" }),
    reservationId: ref().references(() => reservations.id, { onDelete: "restrict" }),
    reason: text(),
    createdBy: ref().references(() => users.id, { onDelete: "restrict" }),
    ...timestamps,
  },
  (t) => [
    index("stock_ledger_unit_idx").on(t.stockUnitId),
    index("stock_ledger_order_item_id_idx").on(t.orderItemId),
    /** Impede baixa ou devolução duplicada da mesma reserva. */
    uniqueIndex("stock_ledger_reservation_entry_unique")
      .on(t.reservationId, t.entryType)
      .where(sql`${t.reservationId} IS NOT NULL`),
    check(
      "stock_ledger_sign_matches_type",
      sql`(${t.entryType} IN ('receipt', 'return') AND ${t.quantity} > 0)
        OR (${t.entryType} IN ('sale', 'loss') AND ${t.quantity} < 0)
        OR (${t.entryType} = 'adjustment' AND ${t.quantity} <> 0)`,
    ),
  ],
);
