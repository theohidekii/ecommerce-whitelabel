/** Envio, reembolso e trocas na tela do pedido. */
import { can, formatMoney } from "@skale/core";
import { getShipment, listOrderReturns, listRefundable, nextReturnSteps } from "@skale/db/aftersales";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import type { getUser } from "@/lib/auth";
import { carrierServices, serviceLabel } from "@/lib/carriers";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";
import { returnStatusLabels } from "../../../pedido/[token]/after-sales";
import { refundAction, returnStepAction, shipmentAction } from "./after-sales-actions";

const stepLabels = {
  requested: "",
  approved: "Aprovar",
  rejected: "Recusar",
  received: "Marcar produto recebido",
  finished: "Concluir",
};

type Props = {
  order: { id: number; status: string; shippingQuote: unknown };
  user: NonNullable<Awaited<ReturnType<typeof getUser>>>;
};

export async function AdminAfterSales({ order, user }: Props) {
  const db = getDb();
  const [shipment, refundable, returns, store] = await Promise.all([
    getShipment(db, order.id),
    listRefundable(db, order.id),
    listOrderReturns(db, order.id),
    getStoreConfig(),
  ]);
  const hidden = <input type="hidden" name="orderId" value={order.id} />;
  const services = store.shipping.services;
  const catalog = await carrierServices();
  // O serviço que o cliente escolheu no checkout já vem marcado.
  const chosen = /^carrier:(\d+)$/.exec((order.shippingQuote as { id?: string } | null)?.id ?? "")?.[1];
  const configured = !!process.env.MELHORENVIO_TOKEN && !!store.sender;
  // Dinheiro só sai com perfil de administrador.
  const mayRefund = can(user, "settings") && refundable.some((payment) => payment.remainingCents > 0);

  return (
    <>
      <section className="space-y-3 text-sm">
        <h2 className="text-lg font-semibold">Envio pelo Melhor Envio</h2>
        {shipment ? (
          <>
            <p>
              Situação: {shipment.status}
              {shipment.tracking && ` · rastreio ${shipment.tracking}`}
            </p>
            {shipment.status === "pending" && <p>Pague e imprima a etiqueta no site do Melhor Envio.</p>}
            <ActionForm action={shipmentAction} className="flex flex-wrap gap-2">
              {hidden}
              <button type="submit" name="intent" value="sync" className={secondaryButton}>
                Atualizar rastreio
              </button>
              <button type="submit" name="intent" value="forget" className={secondaryButton}>
                Desfazer vínculo
              </button>
              <p className="w-full text-muted-foreground">
                Desfazer não cancela nada no Melhor Envio: apague ou cancele o envio lá.
              </p>
            </ActionForm>
          </>
        ) : order.status !== "paid" ? (
          <p>Disponível para pedidos pagos e ainda não enviados.</p>
        ) : !configured ? (
          <p>Para usar, defina o token do Melhor Envio e o remetente em Configurações.</p>
        ) : services.length === 0 ? (
          <p>Marque ao menos um serviço em Transportadoras.</p>
        ) : (
          <ActionForm action={shipmentAction} className="flex flex-wrap items-end gap-3">
            {hidden}
            <label className="space-y-1">
              <span className="block font-medium">Serviço</span>
              <select name="service" defaultValue={chosen && services.includes(chosen) ? chosen : services[0]} className={field}>
                {services.map((service) => (
                  <option key={service} value={service}>
                    {serviceLabel(service, catalog)}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Chave da nota fiscal (44 números)" name="invoiceKey" inputMode="numeric" maxLength={44} />
            <button type="submit" name="intent" value="create" className={primaryButton}>
              Pôr no carrinho do Melhor Envio
            </button>
            <p className="w-full text-muted-foreground">
              Sem a chave, o envio vai com declaração de conteúdo, que não substitui a nota de uma venda. Nada é
              cobrado aqui: o pagamento é feito no site do Melhor Envio.
            </p>
          </ActionForm>
        )}
      </section>

      {returns.length > 0 && (
        <section className="space-y-3 text-sm">
          <h2 className="text-lg font-semibold">Trocas e devoluções</h2>
          {returns.map((request) => (
            <div key={request.id} className="space-y-2 rounded-md border border-border p-3">
              <p className="font-medium">
                {request.kind === "exchange" ? "Troca" : "Devolução"}: {returnStatusLabels[request.status]}
              </p>
              <p className="whitespace-pre-line">{request.reason}</p>
              {request.storeNote && <p className="whitespace-pre-line">Recado enviado: {request.storeNote}</p>}
              {nextReturnSteps(request.status).length > 0 && (
                <ActionForm action={returnStepAction} className="flex flex-wrap items-end gap-2">
                  {hidden}
                  <input type="hidden" name="returnId" value={request.id} />
                  <Field label="Recado ao cliente (opcional)" name="note" maxLength={1000} />
                  {nextReturnSteps(request.status).map((step) => (
                    <button key={step} type="submit" name="intent" value={step} className={secondaryButton}>
                      {stepLabels[step]}
                    </button>
                  ))}
                </ActionForm>
              )}
            </div>
          ))}
          <p className="text-muted-foreground">
            O estoque não volta sozinho: dê entrada no produto quando conferir a peça.
          </p>
        </section>
      )}

      {mayRefund && (
        <section className="space-y-3 text-sm">
          <details>
            <summary className="cursor-pointer text-lg font-semibold">Reembolsar</summary>
            {refundable
              .filter((payment) => payment.remainingCents > 0)
              .map((payment) => (
                <ActionForm key={payment.id} action={refundAction} className="mt-3 flex flex-wrap items-end gap-3">
                  {hidden}
                  <input type="hidden" name="paymentId" value={payment.id} />
                  <p className="w-full">
                    Pagamento por {payment.method === "pix" ? "PIX" : "cartão"}: ainda pode devolver{" "}
                    {formatMoney(payment.remainingCents)}
                  </p>
                  <Field label="Valor (vazio: tudo)" name="amount" inputMode="decimal" />
                  <Field label='Digite "REEMBOLSAR" para confirmar' name="confirm" required autoComplete="off" />
                  <button type="submit" className={secondaryButton}>
                    Devolver o dinheiro
                  </button>
                </ActionForm>
              ))}
            <p className="mt-2 text-muted-foreground">
              O dinheiro volta pelo Mercado Pago e não dá para desfazer. Devolver tudo cancela um pedido ainda não
              enviado.
            </p>
          </details>
        </section>
      )}
    </>
  );
}
