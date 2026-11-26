import { bigint, timestamp } from "drizzle-orm/pg-core";

/** Chave primária padrão. */
export const id = () => bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity();

/** Chave estrangeira para uma coluna `id`. */
export const ref = () => bigint({ mode: "number" });

export const instant = () => timestamp({ withTimezone: true, mode: "date" });

/** `updated_at` é mantido por trigger no banco (ver a migration de regras). */
export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
};
