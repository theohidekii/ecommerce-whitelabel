import { describe, expect, it, vi } from "vitest";
import { createGa4 } from "../src/ga4";

const purchase = {
  clientId: "1.2",
  orderId: 7,
  totalCents: 11500,
  shippingCents: 1500,
  items: [{ sku: "A", name: "Produto", totalCents: 10000 }],
};

describe("Google Analytics pelo servidor", () => {
  it("envia a compra com o número do pedido", async () => {
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 204 }));
    await createGa4({ measurementId: "G-ABC123DEF4", apiSecret: "segredo", send }).purchase(purchase);
    const request = send.mock.calls[0]![0];
    expect(request.url).toBe("https://www.google-analytics.com/mp/collect?measurement_id=G-ABC123DEF4&api_secret=segredo");
    expect(await request.json()).toEqual({
      client_id: "1.2",
      events: [
        {
          name: "purchase",
          params: {
            transaction_id: "7",
            currency: "BRL",
            value: 115,
            shipping: 15,
            items: [{ item_id: "A", item_name: "Produto", price: 100, quantity: 1 }],
          },
        },
      ],
    });
  });

  it("falha, sem expor o segredo, para a fila tentar de novo", async () => {
    const send = vi.fn(async () => new Response(null, { status: 500 }));
    const ga4 = createGa4({ measurementId: "G-ABC123DEF4", apiSecret: "segredo", send });
    await expect(ga4.purchase(purchase)).rejects.toThrow(/^(?!.*segredo).*500/);
  });
});
