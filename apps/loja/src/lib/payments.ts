import "server-only";
import {
  applyGatewayPayment,
  chargeMinutesFor,
  failPayment,
  getOrderById,
  getOrderByToken,
  startPayment,
  type OrderDetails,
} from "@skale/db/orders";
import type { NewPayment } from "@skale/integracoes";
import { closeOpenCharges, getMercadoPago } from "./charges";
import { getDb } from "./db";
import { orderHooks } from "./order-hooks";
import { getStoreConfig } from "./store-config";

export { getMercadoPago };

export class PaymentError extends Error {
  override name = "PaymentError";
}

/** Endereço dos avisos. Só https; `source_news=webhooks` evita o formato antigo, sem assinatura. */
function notificationUrl(domain: string | null) {
  const configured = process.env.MERCADOPAGO_WEBHOOK_URL || (domain ? `https://${domain}/api/webhooks/mercado-pago` : "");
  if (!configured.startsWith("https://") || !URL.canParse(configured)) return undefined;
  const url = new URL(configured);
  url.searchParams.set("source_news", "webhooks");
  return url.toString();
}

/** Cobra o pedido: PIX (devolve o QR Code) ou cartão já tokenizado no navegador. */
export async function payOrder(token: string, card?: NewPayment["card"]) {
  const mercadoPago = getMercadoPago();
  if (!mercadoPago) throw new PaymentError("O pagamento não está configurado nesta loja.");

  const method = card ? "card" : "pix";
  const store = await getStoreConfig();
  const minutes = chargeMinutesFor(store.reservationTtlMinutes);
  const payment = await startPayment(getDb(), token, method, minutes);
  const { order } = payment;

  let result;
  try {
    result = await mercadoPago.createPayment(
      {
        amountCents: payment.amountCents,
        method,
        orderId: order.id,
        description: `Pedido #${order.id}`,
        payer: { email: order.customerEmail!, name: order.customerName!, cpf: order.customerCpf! },
        ...(card ? { card } : {}),
        notificationUrl: notificationUrl(store.domain),
        expiresAt: new Date(payment.createdAt.getTime() + minutes * 60_000),
      },
      payment.idempotencyKey,
    );
  } catch (error) {
    console.error(`Pagamento do pedido ${order.id} falhou`, error);
    // Cartão: o token só vale uma vez, então a próxima tentativa é outra cobrança.
    // PIX: a chave é mantida, para não gerar duas cobranças se a primeira chegou.
    if (card && error instanceof Error && /HTTP 4\d\d/.test(error.message)) await failPayment(getDb(), payment.id);
    throw new PaymentError("Não foi possível processar o pagamento. Confira os dados e tente de novo.");
  }
  await applyGatewayPayment(getDb(), result, orderHooks);
  // O pedido foi cancelado enquanto a cobrança era criada: fecha a que acabou de nascer.
  if ((await getOrderById(getDb(), order.id))?.status === "canceled") {
    await closeOpenCharges(getDb(), mercadoPago, order.id, orderHooks).catch((error: unknown) =>
      console.error(`Falha ao cancelar a cobrança do pedido ${order.id}`, error),
    );
    throw new PaymentError("Este pedido foi cancelado.");
  }
  return result;
}

/** Pergunta ao Mercado Pago como estão os pagamentos em aberto (caso o aviso não chegue). */
export async function syncOrderPayments(order: OrderDetails) {
  const mercadoPago = getMercadoPago();
  if (!mercadoPago) return;
  for (const payment of order.payments) {
    if (payment.status !== "pending" || !payment.providerPaymentId) continue;
    await applyGatewayPayment(getDb(), await mercadoPago.getPayment(payment.providerPaymentId), orderHooks);
  }
}

/**
 * Antes de alterar um pedido: cancela as cobranças abertas no gateway. Se alguma
 * já foi paga, ela é aplicada e o pedido deixa de poder ser alterado.
 */
export async function cancelOpenPayments(token: string) {
  const order = await getOrderByToken(getDb(), token);
  if (!order) return;
  await syncOrderPayments(order);
  const current = await getOrderByToken(getDb(), token);
  const mercadoPago = getMercadoPago();
  if (!mercadoPago || current?.status !== "pending") return;
  for (const payment of current.payments) {
    if (payment.status !== "pending" || !payment.providerPaymentId) continue;
    await applyGatewayPayment(getDb(), await mercadoPago.cancelPayment(payment.providerPaymentId), orderHooks);
  }
}
