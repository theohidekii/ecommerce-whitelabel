import "server-only";
import { finishRefund, startRefund } from "@skale/db/aftersales";
import { AdminError } from "@skale/db/admin";
import { applyGatewayPayment } from "@skale/db/orders";
import { getMercadoPago } from "./charges";
import { getDb } from "./db";
import { orderHooks } from "./order-hooks";

export async function refundPayment(orderId: number, paymentId: number, amountCents: number | null, actor: number) {
  const gateway = getMercadoPago();
  if (!gateway) throw new AdminError("O Mercado Pago não está configurado.");
  const db = getDb();
  const refund = await startRefund(db, orderId, paymentId, amountCents, actor);

  let result;
  try {
    result = await gateway.refundPayment(
      refund.providerPaymentId,
      refund.full ? null : refund.amountCents,
      refund.idempotencyKey,
    );
  } catch (error) {
    console.error(`Reembolso do pedido ${orderId} falhou`, error);
    // Recusa clara libera o valor. Sem resposta, ele fica reservado: o dinheiro pode ter saído.
    if (error instanceof Error && /HTTP 4\d\d/.test(error.message)) {
      await finishRefund(db, refund.id, "failed");
      throw new AdminError("O Mercado Pago recusou o reembolso. Confira o pagamento e o saldo da conta.");
    }
    throw new AdminError("O Mercado Pago não respondeu. Confira lá se o reembolso foi feito antes de tentar de novo.");
  }
  if (result.status === "rejected" || result.status === "cancelled") {
    await finishRefund(db, refund.id, "failed");
    throw new AdminError("O Mercado Pago recusou o reembolso.");
  }
  await finishRefund(db, refund.id, "done");
  // O estado do pagamento vem da consulta: o estorno integral cancela o pedido ainda não enviado.
  await applyGatewayPayment(db, await gateway.getPayment(refund.providerPaymentId), orderHooks);
}
