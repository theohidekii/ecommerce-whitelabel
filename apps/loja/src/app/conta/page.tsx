import { formatMoney, orderStatusLabels } from "@skale/core";
import { listAddresses, listCustomerOrders } from "@skale/db/customers";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { secondaryButton } from "@/components/ui";
import { requireCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { customerLogoutAction, deleteAddressAction } from "./actions";

export const metadata: Metadata = { title: "Minha conta", robots: { index: false } };

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function Account() {
  const customer = await requireCustomer();
  const [orders, addresses] = await Promise.all([
    listCustomerOrders(getDb(), customer.email),
    listAddresses(getDb(), customer.id),
  ]);

  return (
    <div className="max-w-3xl space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Minha conta</h1>
          <p className="text-muted-foreground">
            {customer.name} · {customer.email}
          </p>
        </div>
        <form action={customerLogoutAction}>
          <button type="submit" className={secondaryButton}>
            Sair
          </button>
        </form>
      </div>

      <p>
        <Link href="/conta/desejos" className="underline">
          Minha lista de desejos
        </Link>
      </p>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Meus pedidos</h2>
        {orders.length === 0 ? (
          <p>
            Nenhum pedido com este e-mail ainda.{" "}
            <Link href="/produtos" className="underline">
              Ver produtos
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {orders.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="font-medium">Pedido #{order.id}</span>
                  <span className="block text-sm text-muted-foreground">
                    {date.format(order.createdAt)} · {orderStatusLabels[order.status]}
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  {formatMoney(order.totalCents)}
                  {order.guestToken && (
                    <Link href={`/pedido/${order.guestToken}`} prefetch={false} className="underline">
                      Ver
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Endereços salvos</h2>
        {addresses.length === 0 ? (
          <p>O endereço de cada compra feita com a conta aberta fica guardado aqui.</p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {addresses.map((address) => (
              <li key={address.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>
                  {address.street}, {address.number}
                  {address.complement && `, ${address.complement}`} · {address.district} · {address.city}/{address.state} ·
                  CEP {address.zipCode}
                </span>
                <ActionForm action={deleteAddressAction}>
                  <input type="hidden" name="id" value={address.id} />
                  <button type="submit" className={secondaryButton}>
                    Apagar
                  </button>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-sm">
        <Link href="/conta/recuperar" className="underline">
          Trocar a senha por e-mail
        </Link>
      </p>
    </div>
  );
}
