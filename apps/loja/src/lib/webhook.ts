/**
 * Aviso de pagamento do Mercado Pago. O corpo só diz QUAL pagamento mudou; o
 * estado vem sempre da consulta à API.
 */
import { verifyMercadoPagoSignature, type GatewayPayment } from "@skale/integracoes";

export type WebhookDeps = {
  secret: string;
  getPayment: (id: string) => Promise<GatewayPayment>;
  record: (event: {
    provider: string;
    eventKey: string;
    topic: string | null;
    resourceId: string | null;
    requestId: string | null;
    payload: unknown;
  }) => Promise<{ id: number; shouldProcess: boolean }>;
  apply: (payment: GatewayPayment) => Promise<unknown>;
  finish: (id: number, status: "processed" | "ignored" | "failed", error?: string) => Promise<void>;
};

const MAX_BODY = 64 * 1024;

/** Lê o corpo aos poucos e para ao passar do limite; nulo = grande demais. */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function handleMercadoPagoWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const declared = Number(request.headers.get("content-length"));
  if (declared > MAX_BODY) return new Response(null, { status: 413 });
  const text = await readCapped(request, MAX_BODY);
  if (text === null) return new Response(null, { status: 413 });
  let body: { id?: unknown; type?: unknown; action?: unknown; data?: { id?: unknown } } = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object") body = parsed;
  } catch {
    // Sem corpo válido, o endereço ainda identifica o pagamento.
  }

  const dataId = query.get("data.id") ?? (body.data?.id === undefined ? null : String(body.data.id));
  const requestId = request.headers.get("x-request-id");
  const valid = verifyMercadoPagoSignature({
    header: request.headers.get("x-signature"),
    requestId,
    dataId,
    secret: deps.secret,
  });
  if (!valid || !dataId) {
    // Sem os valores recebidos no log: podem ser de um atacante.
    console.warn("Webhook do Mercado Pago recusado: assinatura inválida ou segredo não configurado");
    return new Response(null, { status: 401 });
  }

  const topic = query.get("type") ?? (typeof body.type === "string" ? body.type : null);
  const action = typeof body.action === "string" ? body.action : (topic ?? "payment");
  const event = await deps.record({
    provider: "mercado_pago",
    eventKey: `${action}:${dataId}:${String(body.id ?? requestId ?? "")}`.slice(0, 200),
    topic,
    resourceId: dataId,
    requestId,
    payload: body,
  });
  if (!event.shouldProcess) return new Response(null, { status: 200 });

  if (topic !== null && topic !== "payment") {
    await deps.finish(event.id, "ignored");
    return new Response(null, { status: 200 });
  }

  try {
    await deps.apply(await deps.getPayment(dataId));
    await deps.finish(event.id, "processed");
    return new Response(null, { status: 200 });
  } catch (error) {
    console.error("Falha ao processar webhook do Mercado Pago", error);
    await deps.finish(event.id, "failed", error instanceof Error ? error.message : String(error));
    return new Response(null, { status: 500 });
  }
}
