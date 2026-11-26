/**
 * Compra registrada pelo servidor (Measurement Protocol do GA4): o pagamento é
 * confirmado quando o cliente muitas vezes já fechou a página.
 */
import { analyticsItems, type TrackedLine } from "@skale/core";
import { send as defaultSend, type Send } from "./http";

export function createGa4(input: { measurementId: string; apiSecret: string; send?: Send }) {
  const send = input.send ?? defaultSend;
  const url = new URL("https://www.google-analytics.com/mp/collect");
  url.searchParams.set("measurement_id", input.measurementId);
  url.searchParams.set("api_secret", input.apiSecret);

  return {
    async purchase(order: {
      clientId: string;
      orderId: number;
      totalCents: number;
      shippingCents: number;
      items: TrackedLine[];
    }) {
      const response = await send(
        new Request(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            client_id: order.clientId,
            events: [
              {
                name: "purchase",
                params: {
                  // O número do pedido evita contar a mesma compra duas vezes.
                  transaction_id: String(order.orderId),
                  currency: "BRL",
                  value: order.totalCents / 100,
                  shipping: order.shippingCents / 100,
                  items: analyticsItems(order.items),
                },
              },
            ],
          }),
        }),
      );
      // Sem o endereço na mensagem: ele leva o segredo.
      if (!response.ok) throw new Error(`Google Analytics respondeu HTTP ${response.status}`);
    },
  };
}
