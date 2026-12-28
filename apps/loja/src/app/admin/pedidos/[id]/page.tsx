import { canTransition, formatMoney, formatQuantity, orderStatusLabels } from "@skale/core";
import { attentionActions, listOrderHistory } from "@skale/db/admin";
import { advanceOrder, cancelOrder, getOrderById } from "@skale/db/orders";
import { notFound } from "next/navigation";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton, secondaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { orderHooks } from "@/lib/order-hooks";
import { AdminAfterSales } from "./after-sales";

const actionLabels: Record<string, string> = {
  paid_without_stock: "Pago sem estoque: separe manualmente ou reembolse",
  payment_amount_mismatch: "Pagamento com valor diferente do pedido",
  payment_needs_attention: "Pagamento recebido fora de hora: verifique reembolso",
  payment_refunded: "Pagamento estornado",
  order_canceled: "Pedido cancelado",
  order_expired: "Cancelado por falta de pagamento",
  order_shipped: "Marcado como enviado",
  order_delivered: "Marcado como entregue",
  return_requested: "Cliente pediu troca ou devolução",
  return_approved: "Troca ou devolução aprovada",
  return_rejected: "Troca ou devolução recusada",
  return_received: "Produto devolvido recebido",
  return_finished: "Troca ou devolução concluída",
  refund_requested: "Reembolso pedido pelo painel",
};

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

async function orderAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("orders");
  return attempt(async () => {
    const read = fields(form);
    const id = read.integer("id", "Pedido");
    const intent = read.text("intent");
    if (intent === "cancel") {
      return cancelOrder(getDb(), id, read.text("reason") || "Cancelado pelo painel", user.id, orderHooks);
    }
    return advanceOrder(
      getDb(),
      id,
      intent === "delivered" ? "delivered" : "shipped",
      { trackingCode: read.optional("trackingCode"), actorUserId: user.id },
      orderHooks,
    );
  });
}

export default async function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("orders");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) notFound();
  const order = await getOrderById(getDb(), id);
  if (!order || order.status === "cart") notFound();
  const history = await listOrderHistory(getDb(), id);
  const address = order.shippingAddress;
  const hidden = <input type="hidden" name="id" value={order.id} />;

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Pedido #{order.id}</h1>
        <p className="font-medium">{orderStatusLabels[order.status]}</p>
        <p className="text-sm text-muted-foreground">Criado em {date.format(order.createdAt)}</p>
      </div>

      {history.some((entry) => attentionActions.includes(entry.action)) && (
        <p role="alert" className="rounded-md border border-red-700 p-3 text-red-700">
          Este pedido pede atenção. Veja o histórico.
        </p>
      )}

      <section className="space-y-3">
        {canTransition(order.status, "shipped") && (
          <ActionForm action={orderAction} className="flex flex-wrap items-end gap-3">
            {hidden}
            <Field label="Código de rastreio" name="trackingCode" maxLength={100} />
            <button type="submit" name="intent" value="shipped" className={primaryButton}>
              Marcar como enviado
            </button>
          </ActionForm>
        )}
        {canTransition(order.status, "delivered") && (
          <ActionForm action={orderAction}>
            {hidden}
            <button type="submit" name="intent" value="delivered" className={primaryButton}>
              Marcar como entregue
            </button>
          </ActionForm>
        )}
        {canTransition(order.status, "canceled") && (
          <details>
            <summary className="cursor-pointer text-sm underline">Cancelar pedido</summary>
            <ActionForm action={orderAction} className="mt-3 flex flex-wrap items-end gap-3">
              {hidden}
              <Field label="Motivo" name="reason" required maxLength={200} />
              <button type="submit" name="intent" value="cancel" className={secondaryButton}>
                Confirmar cancelamento
              </button>
              <p className="w-full text-sm text-muted-foreground">
                O estoque volta e as cobranças em aberto são canceladas no Mercado Pago. O reembolso do que já foi
                pago é feito lá.
              </p>
            </ActionForm>
          </details>
        )}
      </section>

      <AdminAfterSales order={order} user={user} />

      <section className="space-y-1 text-sm">
        <h2 className="text-lg font-semibold">Cliente</h2>
        <p>{order.customerName}</p>
        <p>
          {order.customerEmail} · {order.customerPhone} · CPF {order.customerCpf}
        </p>
        {address && (
          <p>
            {address.street}, {address.number}
            {address.complement && `, ${address.complement}`} · {address.district} · {address.city}/{address.state} · CEP{" "}
            {address.zipCode}
          </p>
        )}
        <p>
          Entrega: {order.shippingMethod}
          {order.trackingCode && ` · rastreio ${order.trackingCode}`}
        </p>
      </section>

      <section className="space-y-2 text-sm">
        <h2 className="text-lg font-semibold">Itens</h2>
        <ul className="divide-y divide-border border-y border-border">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-2">
              <span>
                {item.snapshot.productName} ({item.snapshot.sku}) ·{" "}
                {formatQuantity(item.quantity, { symbol: item.snapshot.unitSymbol ?? "", scale: item.unitScale })}
              </span>
              <span>{formatMoney(item.totalCents)}</span>
            </li>
          ))}
        </ul>
        <p>
          Subtotal {formatMoney(order.subtotalCents)} · cupom {formatMoney(order.couponDiscountCents)} · PIX{" "}
          {formatMoney(order.pixDiscountCents)} · cartão {formatMoney(order.cardSurchargeCents)} · frete{" "}
          {formatMoney(order.shippingCents)}
        </p>
        <p className="text-base font-semibold">Total {formatMoney(order.totalCents)}</p>
      </section>

      {history.length > 0 && (
        <section className="space-y-2 text-sm">
          <h2 className="text-lg font-semibold">Histórico</h2>
          <ul className="space-y-1">
            {history.map((entry) => (
              <li key={entry.id}>
                {date.format(entry.createdAt)} · {actionLabels[entry.action] ?? entry.action}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
