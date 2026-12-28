import { formatMoney, formatQuantity, todayIn } from "@skale/core";
import { STORE_TIME_ZONE } from "@skale/db/cart";
import { lowStock, salesReport } from "@skale/db/reports";
import type { Metadata } from "next";
import Link from "next/link";
import { field, secondaryButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { readPeriod } from "@/lib/period";
import { getStoreConfig } from "@/lib/store-config";

export const metadata: Metadata = { title: "Relatórios" };

const methodLabels: Record<string, string> = { pix: "PIX", card: "Cartão", boleto: "Boleto" };
const shortDay = (day: string) => day.split("-").reverse().join("/");

export default async function Reports({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  await requireUser("settings");
  const { from, to } = readPeriod(await searchParams, todayIn(STORE_TIME_ZONE));
  const store = await getStoreConfig();
  const [report, low] = await Promise.all([salesReport(getDb(), from, to), lowStock(getDb(), store.lowStockAlert)]);
  const best = Math.max(1, ...report.days.map((day) => day.revenueCents));
  const cards = [
    ["Vendas", formatMoney(report.revenueCents)],
    ["Pedidos pagos", String(report.orders)],
    ["Ticket médio", formatMoney(report.averageCents)],
    ["Frete cobrado", formatMoney(report.shippingCents)],
    ["Descontos", formatMoney(report.discountCents)],
    ["Reembolsos no período", formatMoney(report.refundedCents)],
  ];

  return (
    <div className="max-w-3xl space-y-8">
      <h1 className="text-2xl font-semibold">Relatórios</h1>

      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="space-y-1">
          <span className="block font-medium">De</span>
          <input type="date" name="de" defaultValue={from} className={field} />
        </label>
        <label className="space-y-1">
          <span className="block font-medium">Até</span>
          <input type="date" name="ate" defaultValue={to} className={field} />
        </label>
        <button type="submit" className={secondaryButton}>
          Ver período
        </button>
      </form>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-md bg-muted p-3">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Vendas somam pedidos pagos e não cancelados, com o frete. O valor não desconta taxas do Mercado Pago nem
        reembolsos.
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Por dia</h2>
        {report.days.length === 0 ? (
          <p className="text-sm">Nenhuma venda no período.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="py-1">Dia</th>
                <th>Pedidos</th>
                <th>Vendas</th>
                <th aria-hidden="true" className="w-2/5" />
              </tr>
            </thead>
            <tbody>
              {report.days.map((day) => (
                <tr key={day.day} className="border-b border-border">
                  <td className="py-1">{shortDay(day.day)}</td>
                  <td>{day.orders}</td>
                  <td>{formatMoney(day.revenueCents)}</td>
                  <td aria-hidden="true">
                    <div className="h-2 rounded bg-primary" style={{ width: `${(day.revenueCents / best) * 100}%` }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {report.products.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Mais vendidos</h2>
          <ol className="divide-y divide-border border-y border-border text-sm">
            {report.products.map((product, index) => (
              <li key={index} className="flex justify-between gap-3 py-2">
                <span>
                  {index + 1}. {product.name}
                </span>
                <span>
                  {formatQuantity(product.quantity, { symbol: product.symbol, scale: product.scale })} ·{" "}
                  {formatMoney(product.revenueCents)}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-sm">
            Forma de pagamento:{" "}
            {report.methods.map((m) => `${methodLabels[m.method] ?? m.method} ${m.total}`).join(" · ")}
          </p>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Estoque baixo (até {store.lowStockAlert})</h2>
        {low.length === 0 ? (
          <p className="text-sm">Nada abaixo do limite.</p>
        ) : (
          <ul className="divide-y divide-border border-y border-border text-sm">
            {low.map((item) => (
              <li key={item.sku} className="flex justify-between gap-3 py-2">
                <Link href={`/admin/produtos/${item.productId}`} className="underline">
                  {item.name} ({item.sku})
                </Link>
                <span>{formatQuantity(item.available, { symbol: item.symbol, scale: item.scale })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
