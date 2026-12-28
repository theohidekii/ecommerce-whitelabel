import { createHmac } from "node:crypto";
import type { GatewayPayment } from "@skale/integracoes";
import { describe, expect, it } from "vitest";
import { handleMercadoPagoWebhook, type WebhookDeps } from "../src/lib/webhook";

const secret = "segredo";
const payment = { id: "55", status: "approved", amountCents: 1000, externalReference: "1" } as GatewayPayment;

function setup(over: Partial<WebhookDeps> = {}) {
  const calls: string[] = [];
  const processed = new Set<string>();
  const deps: WebhookDeps = {
    secret,
    getPayment: async (id) => (calls.push(`get:${id}`), payment),
    record: async (event) => ({ id: event.eventKey.length, shouldProcess: !processed.has(event.eventKey) }),
    apply: async (p) => void calls.push(`apply:${p.id}:${p.status}`),
    finish: async (_id, status) => {
      calls.push(`finish:${status}`);
    },
    ...over,
  };
  return { deps, calls, processed };
}

function request(options: { dataId?: string; body?: unknown; signature?: string } = {}) {
  const dataId = options.dataId ?? "55";
  const manifest = `id:${dataId};request-id:req-1;ts:1;`;
  const signature = options.signature ?? `ts=1,v1=${createHmac("sha256", secret).update(manifest).digest("hex")}`;
  return new Request(`https://loja.example.test/api/webhooks/mercado-pago?data.id=${dataId}&type=payment`, {
    method: "POST",
    headers: { "x-signature": signature, "x-request-id": "req-1" },
    body: JSON.stringify(options.body ?? { id: 900, type: "payment", action: "payment.updated", data: { id: dataId } }),
  });
}

describe("webhook do Mercado Pago", () => {
  it("consulta o pagamento na API e aplica o que ela diz, não o corpo do aviso", async () => {
    const { deps, calls } = setup();
    const response = await handleMercadoPagoWebhook(
      request({ body: { id: 900, type: "payment", status: "rejected", data: { id: "55" } } }),
      deps,
    );
    expect(response.status).toBe(200);
    expect(calls).toEqual(["get:55", "apply:55:approved", "finish:processed"]);
  });

  it("recusa assinatura inválida sem tocar em nada", async () => {
    const { deps, calls } = setup();
    const response = await handleMercadoPagoWebhook(request({ signature: "ts=1,v1=00" }), deps);
    expect(response.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("recusa tudo quando o segredo não está configurado", async () => {
    const { deps } = setup({ secret: "" });
    expect((await handleMercadoPagoWebhook(request(), deps)).status).toBe(401);
  });

  it("não reprocessa um aviso repetido", async () => {
    const { deps, calls, processed } = setup();
    processed.add("payment.updated:55:900");
    expect((await handleMercadoPagoWebhook(request(), deps)).status).toBe(200);
    expect(calls).toEqual([]);
  });

  it("ignora outros assuntos", async () => {
    const { deps, calls } = setup();
    const body = { id: 1, type: "merchant_order", data: { id: "55" } };
    const response = await handleMercadoPagoWebhook(
      new Request(request({ body }).url.replace("type=payment", "type=merchant_order"), request({ body })),
      deps,
    );
    expect(response.status).toBe(200);
    expect(calls).toEqual(["finish:ignored"]);
  });

  it("responde 500 quando falha, para o Mercado Pago tentar de novo", async () => {
    const { deps, calls } = setup({ getPayment: async () => Promise.reject(new Error("fora do ar")) });
    expect((await handleMercadoPagoWebhook(request(), deps)).status).toBe(500);
    expect(calls).toEqual(["finish:failed"]);
  });

  it("aceita corpo vazio ou inválido se a assinatura confere", async () => {
    const { deps, calls } = setup();
    const base = request();
    const response = await handleMercadoPagoWebhook(
      new Request(base.url, { method: "POST", headers: base.headers, body: "não é json" }),
      deps,
    );
    expect(response.status).toBe(200);
    expect(calls).toContain("apply:55:approved");
  });
});

describe("corpo grande", () => {
  it("recusa com 413 sem ler tudo, com ou sem Content-Length", async () => {
    const { deps, calls } = setup();
    const big = "a".repeat(70 * 1024);
    const url = "https://loja.example.test/api/webhooks/mercado-pago?data.id=55";
    expect((await handleMercadoPagoWebhook(new Request(url, { method: "POST", body: big }), deps)).status).toBe(413);
    const stream = new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(big)), c.close()) });
    const chunked = new Request(url, { method: "POST", body: stream, duplex: "half" } as RequestInit);
    chunked.headers.delete("content-length");
    expect((await handleMercadoPagoWebhook(chunked, deps)).status).toBe(413);
    expect(calls).toEqual([]);
  });
});
