import { sql } from "drizzle-orm";
import { storeSettings } from "../schema";
import type { Db } from "./client";

export function listStoreSettings(db: Db) {
  return db.select({ key: storeSettings.key, value: storeSettings.value }).from(storeSettings);
}

/** Cria ou substitui só as chaves informadas. Valide os valores antes de chamar. */
export async function saveStoreSettings(db: Db, rows: { key: string; value: unknown }[]) {
  if (rows.length === 0) return;
  await db
    .insert(storeSettings)
    .values(rows)
    .onConflictDoUpdate({ target: storeSettings.key, set: { value: sql`excluded.value` } });
}
