import { can } from "@skale/core";
import { dashboardCounts } from "@skale/db/admin";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export default async function AdminHome() {
  const user = await requireUser("panel");
  if (!can(user, "orders")) {
    return <p className="text-muted-foreground">Escolha uma área no menu.</p>;
  }
  const counts = await dashboardCounts(getDb());
  const cards = [
    { label: "Pagos, a enviar", value: counts.toShip, href: "/admin/pedidos?status=paid" },
    { label: "Aguardando pagamento", value: counts.awaitingPayment, href: "/admin/pedidos?status=pending" },
    { label: "Pedem atenção (30 dias)", value: counts.attention, href: "/admin/pedidos" },
  ];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Resumo</h1>
      <ul className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => (
          <li key={card.label}>
            <Link href={card.href} className="block rounded-md border border-border p-4 hover:bg-muted">
              <span className="block text-3xl font-semibold">{card.value}</span>
              <span className="text-sm text-muted-foreground">{card.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
