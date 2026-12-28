import { listOpenReturns } from "@skale/db/aftersales";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { returnStatusLabels } from "../../pedido/[token]/after-sales";

export const metadata: Metadata = { title: "Trocas e devoluções" };

export default async function ReturnsAdmin() {
  await requireUser("orders");
  const rows = await listOpenReturns(getDb());

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Trocas e devoluções abertas</h1>
      <ul className="divide-y divide-border border-y border-border">
        {rows.map(({ request, customerName }) => (
          <li key={request.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
            <span>
              <span className="font-medium">
                Pedido #{request.orderId} · {request.kind === "exchange" ? "Troca" : "Devolução"}
              </span>
              <span className="block text-muted-foreground">
                {customerName} · {returnStatusLabels[request.status]}
              </span>
            </span>
            <Link href={`/admin/pedidos/${request.orderId}`} className="underline">
              Abrir
            </Link>
          </li>
        ))}
        {rows.length === 0 && <li className="py-3 text-sm">Nenhuma solicitação aberta.</li>}
      </ul>
    </div>
  );
}
