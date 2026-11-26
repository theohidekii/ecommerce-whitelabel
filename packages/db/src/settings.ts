import { inArray, sql } from "drizzle-orm";
import { storeSettings } from "../schema";
import type { Db } from "./client";

export async function listStoreSettings(db: Db) {
  // Lido como texto: o Drizzle interpreta de novo um valor de texto, e "11999999999" viraria número.
  const rows = await db
    .select({ key: storeSettings.key, value: sql<string>`${storeSettings.value}::text` })
    .from(storeSettings);
  return rows.map(({ key, value }): { key: string; value: unknown } => ({ key, value: JSON.parse(value) }));
}

/**
 * Cria ou substitui só as chaves informadas e apaga as de `remove`, tudo junto.
 * Valide os valores antes de chamar.
 */
export async function saveStoreSettings(db: Db, rows: { key: string; value: unknown }[], remove: string[] = []) {
  if (rows.length === 0 && remove.length === 0) return;
  await db.transaction(async (tx) => {
    if (remove.length > 0) await tx.delete(storeSettings).where(inArray(storeSettings.key, remove));
    if (rows.length === 0) return;
    await tx
      .insert(storeSettings)
      .values(rows)
      .onConflictDoUpdate({ target: storeSettings.key, set: { value: sql`excluded.value` } });
  });
}
