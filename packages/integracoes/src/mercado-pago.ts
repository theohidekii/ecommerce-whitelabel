/** Mercado Pago: pagamentos e assinatura do webhook. Só no servidor. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { send as defaultSend, type Send } from "./http";

const API = "https://api.mercadopago.com";

const paymentResponse = z.object({
  id: z.coerce.string(),
  status: z.string(),
  status_detail: z.string().nullish(),
  transaction_amount: z.number(),
  external_reference: z.string().nullish(),
  payment_type_id: z.string().nullish(),
  installments: z.number().nullish(),
  point_of_interaction: z
    .object({
      transaction_data: z
        .object({ qr_code: z.string().nullish(), qr_code_base64: z.string().nullish(), ticket_url: z.string().nullish() })
        .nullish(),
    })
    .nullish(),
});

function toPayment(body: unknown) {
  const data = paymentResponse.parse(body);
  const pix = data.point_of_interaction?.transaction_data;
  const type = data.payment_type_id ?? "";
  return {
    id: data.id,
    status: data.status,
    statusDetail: data.status_detail ?? null,
    amountCents: Math.round(data.transaction_amount * 100),
    externalReference: data.external_reference ?? null,
    method: type === "bank_transfer" ? ("pix" as const) : type === "ticket" ? ("boleto" as const) : ("card" as const),
    installments: data.installments ?? 1,
    qrCode: pix?.qr_code ?? null,
    qrCodeBase64: pix?.qr_code_base64 ?? null,
    ticketUrl: pix?.ticket_url ?? null,
  };
}

export type GatewayPayment = ReturnType<typeof toPayment>;

export type NewPayment = {
  amountCents: number;
  method: "pix" | "card";
  orderId: number;
  description: string;
  payer: { email: string; name: string; cpf: string };
  card?: { token: string; paymentMethodId: string; installments: number; issuerId?: string | undefined };
  notificationUrl?: string | undefined;
  /** Validade do PIX. */
  expiresAt?: Date | undefined;
};

/** `baseUrl` só para testes contra um servidor simulado. */
export function createMercadoPago(accessToken: string, send: Send = defaultSend, baseUrl?: string) {
  const api = baseUrl || API;

  async function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await send(
      new Request(`${api}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: "application/json",
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15_000),
      }),
    );
    // O corpo de erro pode ter dados do pagador: não vai para a mensagem.
    if (!response.ok) throw new Error(`Mercado Pago respondeu HTTP ${response.status} em ${method} ${path}`);
    return toPayment(await response.json());
  }

  const paymentPath = (id: string) => {
    if (!/^\d{1,30}$/.test(id)) throw new Error("Id de pagamento inválido");
    return `/v1/payments/${id}`;
  };

  return {
    /** Devolve o dinheiro; sem `amountCents`, o pagamento inteiro. */
    async refundPayment(id: string, amountCents: number | null, idempotencyKey: string) {
      const response = await send(
        new Request(`${api}${paymentPath(id)}/refunds`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${accessToken}`,
            accept: "application/json",
            "content-type": "application/json",
            "x-idempotency-key": idempotencyKey,
          },
          body: JSON.stringify(amountCents === null ? {} : { amount: amountCents / 100 }),
          signal: AbortSignal.timeout(15_000),
        }),
      );
      if (!response.ok) throw new Error(`Mercado Pago respondeu HTTP ${response.status} ao reembolsar`);
      return z.object({ id: z.coerce.string(), status: z.string() }).parse(await response.json());
    },
    createPayment(input: NewPayment, idempotencyKey: string) {
      const [firstName = "", ...rest] = input.payer.name.trim().split(/\s+/);
      const body = {
        transaction_amount: input.amountCents / 100,
        description: input.description,
        external_reference: String(input.orderId),
        ...(input.card
          ? {
              token: input.card.token,
              payment_method_id: input.card.paymentMethodId,
              installments: input.card.installments,
              ...(input.card.issuerId ? { issuer_id: input.card.issuerId } : {}),
            }
          : { payment_method_id: "pix" }),
        ...(input.notificationUrl ? { notification_url: input.notificationUrl } : {}),
        ...(input.expiresAt && !input.card
          ? { date_of_expiration: input.expiresAt.toISOString().replace("Z", "+00:00") }
          : {}),
        payer: {
          email: input.payer.email,
          first_name: firstName,
          last_name: rest.join(" "),
          identification: { type: "CPF", number: input.payer.cpf },
        },
      };
      return request("POST", "/v1/payments", body, { "x-idempotency-key": idempotencyKey });
    },
    getPayment: async (id: string) => request("GET", paymentPath(id)),
    cancelPayment: async (id: string) => request("PUT", paymentPath(id), { status: "cancelled" }),
  };
}

export type MercadoPago = ReturnType<typeof createMercadoPago>;

/**
 * Confere `x-signature` (HMAC-SHA256 de `id:…;request-id:…;ts:…;`). `dataId` é o
 * parâmetro `data.id` do endereço; partes ausentes ficam fora do texto assinado.
 */
export function verifyMercadoPagoSignature(input: {
  header: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string;
}) {
  if (!input.secret || !input.header || !input.dataId) return false;
  const parts = new Map(
    input.header.split(",").map((segment) => {
      const [key = "", value = ""] = segment.split("=", 2);
      return [key.trim(), value.trim()];
    }),
  );
  const timestamp = parts.get("ts");
  const signature = parts.get("v1");
  if (!timestamp || !signature) return false;

  const manifest = [
    `id:${input.dataId.trim().toLowerCase()};`,
    input.requestId ? `request-id:${input.requestId};` : "",
    `ts:${timestamp};`,
  ].join("");
  const expected = Buffer.from(createHmac("sha256", input.secret).update(manifest).digest("hex"));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
