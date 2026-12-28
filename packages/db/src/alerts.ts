/** "Avise-me quando chegar". */
import { sql } from "drizzle-orm";
import type { Transaction } from "./cart";
import type { Db } from "./client";

/** Pedidos de aviso abertos por e-mail. */
const MAX_PER_EMAIL = 10;

/** Há o mínimo à venda? (lote único: o maior lote precisa bastar) */
const enough = sql`case when p.single_lot then va.largest_lot else va.available end >= p.min_quantity`;
const sellable = sql`from product_variants v
  join products p on p.id = v.product_id and p.active
  join categories c on c.id = p.category_id and c.active
  join variant_availability va on va.variant_id = v.id`;

export function requestStockAlert(
  db: Db,
  variantId: number,
  address: string,
): Promise<"saved" | "available" | "unavailable" | "full"> {
  const email = address.trim().toLowerCase();
  return db.transaction(async (tx) => {
    // Pedidos simultâneos do mesmo e-mail não passam do limite.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`alert:${email}`}, 0))`);
    const { rows: found } = await tx.execute<{ enough: boolean }>(
      sql`select ${enough} as enough ${sellable} where v.active and v.id = ${variantId}`,
    );
    if (!found[0]) return "unavailable";
    if (found[0].enough) return "available";
    const { rows } = await tx.execute<{ total: number; mine: number }>(sql`
      select count(*)::int as total, (count(*) filter (where variant_id = ${variantId}))::int as mine
      from stock_alerts where email = ${email}`);
    if (rows[0]!.mine > 0) return "saved";
    if (rows[0]!.total >= MAX_PER_EMAIL) return "full";
    await tx.execute(sql`insert into stock_alerts (variant_id, email) values (${variantId}, ${email})`);
    return "saved";
  });
}

export type StockAlert = { email: string; productName: string; slug: string; variantId: number };

/**
 * Retira os pedidos cujo produto voltou e os entrega a `enqueue` na mesma
 * transação: se a fila falhar, o pedido continua guardado.
 */
export function claimStockAlerts(
  db: Db,
  enqueue: (tx: Transaction, alert: StockAlert) => Promise<void>,
  limit = 100,
) {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ id: string; email: string; name: string; slug: string; variant: string }>(sql`
      select a.id, a.email, p.name, p.slug, v.id as variant ${sellable}
      join stock_alerts a on a.variant_id = v.id
      where v.active and ${enough}
      order by a.id limit ${limit} for update of a skip locked`);
    for (const row of rows) {
      await tx.execute(sql`delete from stock_alerts where id = ${row.id}`);
      await enqueue(tx, { email: row.email, productName: row.name, slug: row.slug, variantId: Number(row.variant) });
    }
    return rows.length;
  });
}
