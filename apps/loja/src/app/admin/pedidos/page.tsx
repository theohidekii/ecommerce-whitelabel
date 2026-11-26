import { formatMoney, orderStatusLabels, type OrderStatus } from "@skale/core";
import { listAdminOrders } from "@skale/db/admin";
import Link from "next/link";
import { field, secondaryButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

const statuses = ["pending", "processing", "paid", "shipped", "delivered", "canceled"] as const;
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

type Params = { status?: string; busca?: string; pagina?: string };

export default async function Orders({ searchParams }: { searchParams: Promise<Params> }) {
  await requireUser("orders");
  const params = await searchParams;
  const status = statuses.find((value) => value === params.status);
  const search = String(params.busca ?? "").slice(0, 100);
  const page = Math.max(1, Number(params.pagina) || 1);
  const result = await listAdminOrders(getDb(), { ...(status ? { status } : {}), search, page });
  const pageHref = (target: number) =>
    `/admin/pedidos?${new URLSearchParams({ ...(status ? { status } : {}), ...(search ? { busca: search } : {}), pagina: String(target) })}`;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Pedidos</h1>
      <form className="flex flex-wrap gap-2">
        <input type="search" name="busca" defaultValue={search} placeholder="Nome, e-mail ou número" aria-label="Buscar" className={`${field} max-w-xs`} />
        <select name="status" defaultValue={status ?? ""} aria-label="Situação" className={`${field} max-w-xs`}>
          <option value="">Todas as situações</option>
          {statuses.map((value) => (
            <option key={value} value={value}>
              {orderStatusLabels[value as OrderStatus]}
            </option>
          ))}
        </select>
        <button type="submit" className={secondaryButton}>
          Filtrar
        </button>
      </form>
      <ul className="divide-y divide-border text-sm">
        {result.items.map((order) => (
          <li key={order.id}>
            <Link href={`/admin/pedidos/${order.id}`} className="flex flex-wrap justify-between gap-2 py-3 hover:bg-muted">
              <span>
                <strong>#{order.id}</strong> · {order.customerName ?? "Sem nome"} · {date.format(order.createdAt)}
              </span>
              <span>
                {orderStatusLabels[order.status]} · {formatMoney(order.totalCents)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {result.total === 0 && <p className="text-muted-foreground">Nenhum pedido.</p>}
      {result.pageCount > 1 && (
        <nav aria-label="Páginas" className="flex gap-4 text-sm">
          {page > 1 && <Link href={pageHref(page - 1)} className="underline">Anterior</Link>}
          <span>Página {page} de {result.pageCount}</span>
          {page < result.pageCount && <Link href={pageHref(page + 1)} className="underline">Próxima</Link>}
        </nav>
      )}
    </div>
  );
}
