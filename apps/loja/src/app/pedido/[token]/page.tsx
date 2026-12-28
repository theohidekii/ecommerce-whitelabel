import { formatMoney, formatQuantity, orderStatusLabels } from "@skale/core";
import { getOrderByToken } from "@skale/db/orders";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { primaryButton, secondaryButton } from "@/components/ui";
import { getDb } from "@/lib/db";
import { generatePixAction, reopenAction, syncAction } from "./actions";
import { AutoSync } from "./auto-sync";
import { AfterSales } from "./after-sales";
import { CardForm } from "./card-form";

// O endereço é a chave de acesso ao pedido: não indexar nem repassar a outros sites.
export const metadata: Metadata = { title: "Seu pedido", robots: { index: false }, referrer: "no-referrer" };

export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = await getOrderByToken(getDb(), token);
  if (!order) notFound();
  if (order.status === "cart") redirect("/carrinho");

  const publicKey = process.env.MERCADOPAGO_PUBLIC_KEY;
  const configured = !!process.env.MERCADOPAGO_ACCESS_TOKEN;
  const open = order.payments.find((p) => p.status === "pending" && p.providerPaymentId);
  const pix =
    order.paymentMethod === "pix"
      ? (open?.payload as { qrCode?: string; qrCodeBase64?: string | null } | null | undefined)
      : null;
  const rejected = order.status === "pending" && order.payments[0]?.status === "failed";
  const address = order.shippingAddress;

  const rows = [
    ["Subtotal", order.subtotalCents],
    ["Desconto do cupom", -order.couponDiscountCents],
    ["Desconto no PIX", -order.pixDiscountCents],
    ["Acréscimo no cartão", order.cardSurchargeCents],
  ] as const;

  return (
    <div className="max-w-2xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Pedido #{order.id}</h1>
        <p role="status" className="font-medium">
          {orderStatusLabels[order.status]}
        </p>
        <p className="text-sm text-muted-foreground">
          Guarde o endereço desta página: é por ele que você acompanha o pedido.
        </p>
        {order.trackingCode && <p>Código de rastreio: {order.trackingCode}</p>}
      </div>

      {order.status === "pending" && (
        <section className="space-y-4 rounded-md border border-border p-4">
          <h2 className="text-lg font-semibold">Pagamento de {formatMoney(order.totalCents)}</h2>
          {rejected && (
            <p role="alert" className="text-red-700">
              O último pagamento não foi aprovado. Você pode tentar de novo.
            </p>
          )}
          {!configured && <p>O pagamento on-line não está disponível. Fale com a loja.</p>}

          {configured && order.paymentMethod === "pix" && (
            <>
              {pix?.qrCode ? (
                <div className="space-y-3">
                  {pix.qrCodeBase64 && (
                    <img src={`data:image/png;base64,${pix.qrCodeBase64}`} alt="QR Code do PIX" className="w-56" />
                  )}
                  <label className="block space-y-1">
                    <span className="text-sm font-medium">PIX copia e cola</span>
                    <textarea readOnly rows={4} value={pix.qrCode} className="w-full rounded-md border border-border p-2 text-xs" />
                  </label>
                  <ActionForm action={syncAction}>
                    <input type="hidden" name="token" value={token} />
                    <button type="submit" className={secondaryButton}>
                      Já paguei, atualizar
                    </button>
                  </ActionForm>
                  <AutoSync token={token} />
                </div>
              ) : (
                <ActionForm action={generatePixAction}>
                  <input type="hidden" name="token" value={token} />
                  <button type="submit" className={primaryButton}>
                    Gerar PIX
                  </button>
                </ActionForm>
              )}
            </>
          )}

          {configured &&
            order.paymentMethod === "card" &&
            (publicKey ? (
              <CardForm publicKey={publicKey} token={token} amountCents={order.totalCents} />
            ) : (
              <p>O pagamento com cartão não está configurado. Altere o pedido e escolha PIX.</p>
            ))}

          <ActionForm action={reopenAction}>
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="text-sm underline">
              Alterar o pedido
            </button>
          </ActionForm>
        </section>
      )}

      {order.status === "processing" && <AutoSync token={token} />}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Itens</h2>
        <ul className="divide-y divide-border border-y border-border">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-4 py-3">
              <span>
                {item.snapshot.productName}
                <span className="block text-sm text-muted-foreground">
                  {[
                    Object.values(item.snapshot.options ?? {}).join(" / "),
                    formatQuantity(item.quantity, { symbol: item.snapshot.unitSymbol ?? "", scale: item.unitScale }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span>{formatMoney(item.totalCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 text-sm">
          {rows
            .filter(([, cents], index) => index === 0 || cents !== 0)
            .map(([label, cents]) => (
              <div key={label} className="flex justify-between">
                <dt>{label}</dt>
                <dd>{formatMoney(cents)}</dd>
              </div>
            ))}
          <div className="flex justify-between">
            <dt>Entrega ({order.shippingMethod})</dt>
            <dd>{formatMoney(order.shippingCents)}</dd>
          </div>
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(order.totalCents)}</dd>
          </div>
        </dl>
      </section>

      {address && (
        <section className="space-y-1 text-sm">
          <h2 className="text-lg font-semibold">Endereço</h2>
          <p>
            {address.street}, {address.number}
            {address.complement && `, ${address.complement}`}
          </p>
          <p>
            {address.district} · {address.city}/{address.state} · CEP {address.zipCode}
          </p>
        </section>
      )}

      <AfterSales token={token} orderId={order.id} status={order.status} />
    </div>
  );
}
