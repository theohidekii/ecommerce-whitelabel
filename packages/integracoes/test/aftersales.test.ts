import { describe, expect, it, vi } from "vitest";
import { createMelhorEnvioShipments } from "../src/melhor-envio-envios";
import { createMercadoPago } from "../src/mercado-pago";

type Send = (request: Request) => Promise<Response>;
const reply = (body: unknown, status = 200) => vi.fn<Send>(async () => Response.json(body, { status }));

describe("reembolso no Mercado Pago", () => {
  it("manda a chave de idempotência; sem valor, devolve tudo", async () => {
    const send = reply({ id: 9, status: "approved" }, 201);
    const gateway = createMercadoPago("token", send);
    expect(await gateway.refundPayment("123", null, "chave-1")).toEqual({ id: "9", status: "approved" });
    const request = send.mock.calls[0]![0];
    expect([request.method, request.url]).toEqual(["POST", "https://api.mercadopago.com/v1/payments/123/refunds"]);
    expect(request.headers.get("x-idempotency-key")).toBe("chave-1");
    expect(await request.text()).toBe("{}");
    await gateway.refundPayment("123", 1050, "chave-2");
    expect(await send.mock.calls[1]![0].json()).toEqual({ amount: 10.5 });
  });

  it("diz o status HTTP quando é recusado", async () => {
    await expect(createMercadoPago("t", reply({}, 400)).refundPayment("1", null, "k")).rejects.toThrow("HTTP 400");
  });
});

const sender = {
  name: "Loja", document: "11222333000181", stateRegister: "ISENTO", phone: "11988887777", email: "a@b.com",
  address: "Rua A", number: "1", complement: null, district: "Centro", city: "São Paulo", state: "SP", zipCode: "01001000",
};
const input = {
  serviceId: 2,
  sender,
  recipient: {
    name: "Maria", document: "52998224725", phone: "11977776666", email: "m@b.com",
    address: "Rua B", number: "2", complement: "ap 3", district: "Sul", city: "Rio", state: "RJ", zipCode: "20000000",
  },
  products: [{ name: "Tricoline", totalCents: 4990 }],
  parcel: { weightGrams: 350, lengthCm: 20, widthCm: 15, heightCm: 5 },
  insuranceCents: 4990,
  invoiceKey: null as string | null,
};
const client = (send: Send) => createMelhorEnvioShipments({ token: "t", userAgent: "Loja (a@b.com)" }, send);

describe("envio no carrinho do Melhor Envio", () => {
  it("sem nota, vai como declaração de conteúdo", async () => {
    const send = reply({ id: "x".repeat(36) }, 201);
    expect(await client(send).addToCart(input)).toBe("x".repeat(36));
    const request = send.mock.calls[0]![0];
    expect(request.url).toBe("https://melhorenvio.com.br/api/v2/me/cart");
    expect(request.headers.get("user-agent")).toBe("Loja (a@b.com)");
    const body = (await request.json()) as Record<"options" | "from", Record<string, unknown>>;
    expect(body).toMatchObject({
      service: 2,
      from: { company_document: "11222333000181", document: "", postal_code: "01001000", country_id: "BR" },
      to: { document: "52998224725", state_abbr: "RJ", complement: "ap 3" },
      products: [{ name: "Tricoline", quantity: "1", unitary_value: "49.90" }],
      volumes: [{ weight: 0.35, length: 20, width: 15, height: 5 }],
      options: { insurance_value: 49.9, non_commercial: true },
    });
    expect(body.options).not.toHaveProperty("invoice");
  });

  it("com a chave da nota, vai como envio comercial", async () => {
    const send = reply({ id: "x".repeat(36) }, 201);
    await client(send).addToCart({ ...input, invoiceKey: "1".repeat(44) });
    const body = (await send.mock.calls[0]![0].json()) as Record<"options" | "from", Record<string, unknown>>;
    expect(body.options).toMatchObject({ non_commercial: false, invoice: { key: "1".repeat(44) } });
    expect(body.from.state_register).toBe("ISENTO");
  });

  it("mostra o motivo da recusa", async () => {
    const send = reply({ error: { volumes: [["Peso não informado"]] } }, 422);
    await expect(client(send).addToCart(input)).rejects.toThrow("Peso não informado");
  });

  it("lê o rastreio pelas datas, com o status como apoio", async () => {
    const send = reply({
      a: { status: "posted", tracking: "BR1", posted_at: "2026-01-01 10:00:00", delivered_at: null, canceled_at: null },
      b: { status: "delivered", tracking: null, melhorenvio_tracking: "ME2" },
      c: { status: "released", tracking: null },
    });
    expect(await client(send).tracking(["a", "b", "c"])).toEqual({
      a: { status: "posted", tracking: "BR1", posted: true, delivered: false, canceled: false },
      b: { status: "delivered", tracking: "ME2", posted: true, delivered: true, canceled: false },
      c: { status: "released", tracking: null, posted: false, delivered: false, canceled: false },
    });
  });
});
