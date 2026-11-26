import { applyGatewayPayment, recordWebhookEvent, updateWebhookEvent } from "@skale/db/orders";
import { getDb } from "@/lib/db";
import { orderHooks } from "@/lib/order-hooks";
import { getMercadoPago } from "@/lib/payments";
import { handleMercadoPagoWebhook } from "@/lib/webhook";

export function POST(request: Request) {
  const mercadoPago = getMercadoPago();
  if (!mercadoPago) return new Response(null, { status: 503 });
  return handleMercadoPagoWebhook(request, {
    secret: process.env.MERCADOPAGO_WEBHOOK_SECRET ?? "",
    getPayment: (id) => mercadoPago.getPayment(id),
    record: (event) => recordWebhookEvent(getDb(), event),
    apply: (payment) => applyGatewayPayment(getDb(), payment, orderHooks),
    finish: (id, status, error) => updateWebhookEvent(getDb(), id, status, error),
  });
}
