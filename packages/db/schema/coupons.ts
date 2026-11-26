import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgEnum, pgTable, text } from "drizzle-orm/pg-core";
import { id, ref, timestamps } from "./_shared";
import { users } from "./users";

export const couponType = pgEnum("coupon_type", ["percent", "fixed"]);

export const coupons = pgTable(
  "coupons",
  {
    id: id(),
    /** Sempre em maiúsculas e sem espaços nas pontas. */
    code: text().notNull().unique(),
    type: couponType().notNull(),
    /** Preenchido quando type = percent (1000 = 10%). */
    percentBps: integer(),
    /** Preenchido quando type = fixed. */
    amountCents: integer(),
    minOrderCents: integer(),
    usageLimit: integer(),
    usageCount: integer().notNull().default(0),
    /** Último dia em que o cupom vale (inclusive). */
    validUntil: date({ mode: "string" }),
    restrictedUserId: ref().references(() => users.id, { onDelete: "cascade" }),
    active: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("coupons_restricted_user_id_idx").on(t.restrictedUserId),
    check("coupons_code_normalized", sql`${t.code} = upper(btrim(${t.code})) AND char_length(${t.code}) BETWEEN 1 AND 50`),
    check(
      "coupons_value_matches_type",
      sql`(${t.type} = 'percent' AND ${t.percentBps} IS NOT NULL AND ${t.percentBps} BETWEEN 1 AND 10000 AND ${t.amountCents} IS NULL)
        OR (${t.type} = 'fixed' AND ${t.amountCents} IS NOT NULL AND ${t.amountCents} > 0 AND ${t.percentBps} IS NULL)`,
    ),
    check("coupons_min_order_positive", sql`${t.minOrderCents} >= 0`),
    check("coupons_usage_positive", sql`${t.usageLimit} > 0 AND ${t.usageCount} >= 0`),
  ],
);
