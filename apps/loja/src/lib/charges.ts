/**
 * Cobranças em aberto no gateway: fecha as de pedidos cancelados e cancela os
 * pedidos que passaram do prazo sem pagamento. Sem "server-only": roda também
 * na fila e no `instrumentation.ts`.
 */
import { gatewayPaymentStatus } from "@skale/core";
import type { Db } from "@skale/db/client";
import {
  applyGatewayPayment,
  expireOrder,
  getOrderById,
  listExpiredOrders,
  listOpenCharges,
  type ExpiryRules,
  type GatewayUpdate,
  type OrderHooks,
} from "@skale/db/orders";
import { createMercadoPago } from "@skale/integracoes";

export type Gateway = {
  getPayment: (id: string) => Promise<GatewayUpdate>;
  cancelPayment: (id: string) => Promise<GatewayUpdate>;
};

export function getMercadoPago() {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  return token ? createMercadoPago(token, undefined, process.env.MERCADOPAGO_BASE_URL) : null;
}

/**
 * Cancela no gateway o que ainda pode ser pago de um pedido cancelado. Uma
 * cobrança já paga é aplicada e fica registrada para reembolso. Falha do gateway
 * é lançada, para a fila tentar de novo.
 */
export async function closeOpenCharges(db: Db, gateway: Gateway, orderId: number, hooks: OrderHooks = {}) {
  if ((await getOrderById(db, orderId))?.status !== "canceled") return;
  for (const id of await listOpenCharges(db, orderId)) {
    const current = await gateway.getPayment(id);
    await applyGatewayPayment(db, current, hooks);
    if (gatewayPaymentStatus(current.status) !== "pending") continue;
    await applyGatewayPayment(db, await gateway.cancelPayment(id), hooks);
  }
}

/**
 * Cancela os pedidos vencidos e devolve os ids. Antes, pergunta ao gateway pelas
 * cobranças abertas: quem pagou e não teve o aviso entregue não é cancelado. Sem
 * resposta do gateway, o pedido espera a próxima rodada. As cobranças que
 * sobrarem são canceladas pela fila, como em qualquer cancelamento.
 */
export async function expireUnpaidOrders(
  db: Db,
  gateway: Gateway | null,
  rules: ExpiryRules,
  hooks: OrderHooks = {},
  onError: (error: unknown, orderId: number) => void = (error, orderId) =>
    console.error(`Falha ao cancelar o pedido ${orderId} por falta de pagamento`, error),
) {
  if (rules.afterHours <= 0) return [];
  const expired: number[] = [];
  for (const orderId of await listExpiredOrders(db, rules)) {
    try {
      const open = await listOpenCharges(db, orderId);
      if (open.length > 0 && !gateway) continue;
      for (const id of open) await applyGatewayPayment(db, await gateway!.getPayment(id), hooks);
      if (await expireOrder(db, orderId, rules, hooks)) expired.push(orderId);
    } catch (error) {
      onError(error, orderId);
    }
  }
  return expired;
}
