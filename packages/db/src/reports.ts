/** Relatórios do painel. Datas no fuso da loja; só entra o que foi pago e não cancelado. */
import { sql } from "drizzle-orm";
import { auditLog } from "../schema";
import { STORE_TIME_ZONE } from "./cart";
import type { Db } from "./client";

/** `from` e `to` são dias `AAAA-MM-DD`, incluídos. */
export async function salesReport(db: Db, from: string, to: string) {
  const day = sql`(o.paid_at at time zone ${STORE_TIME_ZONE})::date`;
  const inPeriod = sql`o.status in ('paid', 'shipped', 'delivered') and ${day} between ${from}::date and ${to}::date`;

  const [totals, days, products, methods] = await Promise.all([
    db.execute<{ orders: number; revenue: string; shipping: string; discounts: string; refunded: string }>(sql`
      select count(*)::int as orders,
        coalesce(sum(o.total_cents), 0) as revenue,
        coalesce(sum(o.shipping_cents), 0) as shipping,
        coalesce(sum(o.coupon_discount_cents + o.pix_discount_cents), 0) as discounts,
        (select coalesce(sum(r.amount_cents), 0) from refunds r where r.status <> 'failed'
          and (r.created_at at time zone ${STORE_TIME_ZONE})::date between ${from}::date and ${to}::date) as refunded
      from orders o where ${inPeriod}`),
    db.execute<{ day: string; orders: number; revenue: string }>(sql`
      select to_char(${day}, 'YYYY-MM-DD') as day, count(*)::int as orders, sum(o.total_cents) as revenue
      from orders o where ${inPeriod} group by 1 order by 1`),
    db.execute<{ name: string; symbol: string | null; scale: number; quantity: string; revenue: string }>(sql`
      select min(i.snapshot->>'productName') as name, min(i.snapshot->>'unitSymbol') as symbol,
        min(i.unit_scale) as scale, sum(i.quantity) as quantity, sum(i.total_cents) as revenue
      from orders o join order_items i on i.order_id = o.id
      where ${inPeriod} group by i.product_id order by revenue desc limit 10`),
    db.execute<{ method: string; total: number }>(sql`
      select p.method::text as method, count(*)::int as total
      from orders o join payments p on p.order_id = o.id and p.status = 'paid'
      where ${inPeriod} group by 1 order by 2 desc`),
  ]);

  const summary = totals.rows[0]!;
  const revenueCents = Number(summary.revenue);
  return {
    orders: summary.orders,
    revenueCents,
    averageCents: summary.orders > 0 ? Math.round(revenueCents / summary.orders) : 0,
    shippingCents: Number(summary.shipping),
    discountCents: Number(summary.discounts),
    refundedCents: Number(summary.refunded),
    days: days.rows.map((row) => ({ day: row.day, orders: row.orders, revenueCents: Number(row.revenue) })),
    products: products.rows.map((row) => ({
      name: row.name,
      symbol: row.symbol ?? "",
      scale: row.scale,
      quantity: Number(row.quantity),
      revenueCents: Number(row.revenue),
    })),
    methods: methods.rows,
  };
}

/** Variantes à venda com até `threshold` unidades de venda disponíveis. */
export async function lowStock(db: Db, threshold: number) {
  if (threshold <= 0) return [];
  const { rows } = await db.execute<{
    productId: string;
    name: string;
    sku: string;
    symbol: string;
    scale: number;
    available: number;
  }>(sql`
    select p.id as "productId", p.name, v.sku, p.unit_symbol as symbol, p.unit_scale as scale, va.available
    from product_variants v
    join products p on p.id = v.product_id and p.active
    join variant_availability va on va.variant_id = v.id
    where v.active and va.available <= ${threshold}::bigint * p.unit_scale
    order by va.available, p.name, v.sku limit 100`);
  return rows.map((row) => ({ ...row, productId: Number(row.productId), available: Number(row.available) }));
}

/** Pedidos do período (pela data de criação), uma linha cada. Registra quem baixou. */
export async function exportOrders(db: Db, from: string, to: string, actorUserId: number): Promise<string[][]> {
  const { rows } = await db.execute<Record<string, string | null>>(sql`
    select o.id::text as numero,
      to_char(o.created_at at time zone ${STORE_TIME_ZONE}, 'DD/MM/YYYY HH24:MI') as criado,
      to_char(o.paid_at at time zone ${STORE_TIME_ZONE}, 'DD/MM/YYYY HH24:MI') as pago,
      o.status::text as situacao, o.customer_name as nome, o.customer_email as email, o.customer_phone as telefone,
      o.customer_cpf as cpf,
      o.shipping_address->>'street' as rua, o.shipping_address->>'number' as num, o.shipping_address->>'complement' as complemento,
      o.shipping_address->>'district' as bairro, o.shipping_address->>'city' as cidade, o.shipping_address->>'state' as uf,
      o.shipping_address->>'zipCode' as cep, o.shipping_method as entrega, o.tracking_code as rastreio,
      (select string_agg((i.snapshot->>'sku') || ' x ' || replace((round(i.quantity::numeric / i.unit_scale, 3))::float8::text, '.', ','), ' | ' order by i.id)
        from order_items i where i.order_id = o.id) as itens,
      replace((o.subtotal_cents / 100.0)::numeric(12,2)::text, '.', ',') as subtotal,
      replace(((o.coupon_discount_cents + o.pix_discount_cents) / 100.0)::numeric(12,2)::text, '.', ',') as desconto,
      replace((o.shipping_cents / 100.0)::numeric(12,2)::text, '.', ',') as frete,
      replace((o.total_cents / 100.0)::numeric(12,2)::text, '.', ',') as total
    from orders o
    where o.status <> 'cart' and (o.created_at at time zone ${STORE_TIME_ZONE})::date between ${from}::date and ${to}::date
    order by o.id limit 20000`);
  await db.insert(auditLog).values({ actorUserId, action: "orders_exported", entityType: "orders", data: { from, to, rows: rows.length } });
  const header = ["numero", "criado", "pago", "situacao", "nome", "email", "telefone", "cpf", "rua", "num", "complemento", "bairro", "cidade", "uf", "cep", "entrega", "rastreio", "itens", "subtotal", "desconto", "frete", "total"];
  return [header, ...rows.map((row) => header.map((column) => row[column] ?? ""))];
}
