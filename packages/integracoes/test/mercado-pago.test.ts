import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMercadoPago, verifyMercadoPagoSignature } from "../src/mercado-pago";

const response = {
  id: 158302298737,
  status: "pending",
  status_detail: "pending_waiting_transfer",
  transaction_amount: 31.13,
  external_reference: "12",
  payment_method_id: "pix",
  payment_type_id: "bank_transfer",
  point_of_interaction: { transaction_data: { qr_code: "000201...", qr_code_base64: "iVBOR", ticket_url: "https://x" } },
};

function fakeFetch(status = 200, body: unknown = response) {
  const requests: Request[] = [];
  const send = async (request: Request) => {
    requests.push(request);
    return Response.json(body, { status });
  };
  return { requests, send };
}

describe("API do Mercado Pago (MercadoPagoCheckoutTest)", () => {
  it("cria o pagamento com a chave de idempotência recebida", async () => {
    const { requests, send } = fakeFetch(201);
    const payment = await createMercadoPago("tok", send).createPayment(
      {
        amountCents: 3113,
        method: "pix",
        orderId: 12,
        description: "Pedido #12",
        payer: { email: "a@example.test", name: "Maria da Silva", cpf: "52998224725" },
        notificationUrl: "https://loja.example.test/api/webhooks/mercado-pago",
        expiresAt: new Date("2026-03-10T12:00:00.000Z"),
      },
      "chave-1",
    );

    const [request] = requests;
    expect(request?.url).toBe("https://api.mercadopago.com/v1/payments");
    expect(request?.headers.get("x-idempotency-key")).toBe("chave-1");
    expect(request?.headers.get("authorization")).toBe("Bearer tok");
    expect(await request!.json()).toEqual({
      transaction_amount: 31.13,
      description: "Pedido #12",
      external_reference: "12",
      payment_method_id: "pix",
      notification_url: "https://loja.example.test/api/webhooks/mercado-pago",
      date_of_expiration: "2026-03-10T12:00:00.000+00:00",
      payer: {
        email: "a@example.test",
        first_name: "Maria",
        last_name: "da Silva",
        identification: { type: "CPF", number: "52998224725" },
      },
    });
    expect(payment).toMatchObject({
      id: "158302298737",
      status: "pending",
      amountCents: 3113,
      externalReference: "12",
      method: "pix",
      qrCode: "000201...",
      qrCodeBase64: "iVBOR",
    });
  });

  it("envia os dados do cartão tokenizado", async () => {
    const { requests, send } = fakeFetch(201, { ...response, payment_type_id: "credit_card" });
    const payment = await createMercadoPago("tok", send).createPayment(
      {
        amountCents: 1000,
        method: "card",
        orderId: 1,
        description: "Pedido #1",
        payer: { email: "a@example.test", name: "A", cpf: "52998224725" },
        card: { token: "card-token", paymentMethodId: "visa", installments: 3, issuerId: "25" },
      },
      "k",
    );
    expect(await requests[0]!.json()).toMatchObject({
      token: "card-token",
      payment_method_id: "visa",
      installments: 3,
      issuer_id: "25",
    });
    expect(payment.method).toBe("card");
  });

  it("consulta e cancela pelo id", async () => {
    const { requests, send } = fakeFetch();
    const api = createMercadoPago("tok", send);
    await api.getPayment("123");
    await api.cancelPayment("123");
    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ["GET", "https://api.mercadopago.com/v1/payments/123"],
      ["PUT", "https://api.mercadopago.com/v1/payments/123"],
    ]);
    expect(await requests[1]!.json()).toEqual({ status: "cancelled" });
  });

  it("não aceita id que mudaria o endereço consultado", async () => {
    const { requests, send } = fakeFetch();
    await expect(createMercadoPago("tok", send).getPayment("../users/me")).rejects.toThrow("inválido");
    expect(requests).toEqual([]);
  });

  it("falha com o status HTTP, sem expor o corpo da resposta", async () => {
    const api = createMercadoPago("tok", fakeFetch(400, { message: "dados sensíveis" }).send);
    await expect(api.getPayment("1")).rejects.toThrow(/HTTP 400/);
    await expect(api.getPayment("1")).rejects.not.toThrow(/sensíveis/);
  });
});

describe("assinatura do webhook", () => {
  const secret = "segredo";
  const sign = (manifest: string) => createHmac("sha256", secret).update(manifest).digest("hex");
  const header = `ts=1700000000,v1=${sign("id:abc123;request-id:req-1;ts:1700000000;")}`;
  const input = { header, requestId: "req-1", dataId: "ABC123", secret };

  it("aceita a assinatura correta, com o id em minúsculas", () => {
    expect(verifyMercadoPagoSignature(input)).toBe(true);
  });

  it("aceita espaços no cabeçalho", () => {
    expect(verifyMercadoPagoSignature({ ...input, header: header.replace(",", ", ") })).toBe(true);
  });

  it.each([
    ["outro segredo", { secret: "x" }],
    ["outro id", { dataId: "zzz" }],
    ["outra requisição", { requestId: "req-2" }],
    ["sem cabeçalho", { header: null }],
    ["sem v1", { header: "ts=1700000000" }],
    ["hash truncado", { header: header.slice(0, -2) }],
    ["segredo não configurado", { secret: "" }],
    ["sem id", { dataId: null }],
  ])("recusa %s", (_label, over) => {
    expect(verifyMercadoPagoSignature({ ...input, ...over })).toBe(false);
  });

  it("monta o texto sem o request-id quando ele não vem", () => {
    const withoutRequest = `ts=1,v1=${sign("id:9;ts:1;")}`;
    expect(verifyMercadoPagoSignature({ header: withoutRequest, requestId: null, dataId: "9", secret })).toBe(true);
  });
});
