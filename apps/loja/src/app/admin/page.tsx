import { can, missingLegalData } from "@skale/core";
import { dashboardCounts } from "@skale/db/admin";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";

export default async function AdminHome() {
  const user = await requireUser("panel");
  if (!can(user, "orders")) {
    return <p className="text-muted-foreground">Escolha uma área no menu.</p>;
  }
  const counts = await dashboardCounts(getDb());
  const missing = can(user, "settings") ? missingLegalData(await getStoreConfig()) : [];
  const cards = [
    { label: "Pagos, a enviar", value: counts.toShip, href: "/admin/pedidos?status=paid" },
    { label: "Aguardando pagamento", value: counts.awaitingPayment, href: "/admin/pedidos?status=pending" },
    { label: "Pedem atenção (30 dias)", value: counts.attention, href: "/admin/pedidos" },
  ];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Resumo</h1>
      {missing.length > 0 && (
        <p role="alert" className="rounded-md border border-red-700 p-3 text-sm text-red-700">
          Faltam dados obrigatórios da loja: {missing.join(", ")}.{" "}
          <Link href="/admin/configuracoes" className="underline">
            Preencher
          </Link>
        </p>
      )}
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
