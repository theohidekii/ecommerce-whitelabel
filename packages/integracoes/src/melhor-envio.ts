import type { CarrierQuote, ShippingQuote } from "@skale/core";
import { z } from "zod";
import { send as defaultSend, type Send } from "./http";

const PRODUCTION = "https://melhorenvio.com.br";

const service = z.object({
  id: z.coerce.string(),
  name: z.string().optional(),
  price: z.coerce.number().nonnegative().optional(),
  custom_price: z.coerce.number().nonnegative().optional(),
  delivery_time: z.coerce.number().optional(),
  error: z.unknown().optional(),
  company: z.object({ name: z.string() }).optional(),
});

const catalogEntry = z.object({
  id: z.coerce.string(),
  name: z.string(),
  status: z.string(),
  requirements: z.array(z.string()).default([]),
  company: z.object({ name: z.string() }),
});

export type CarrierService = {
  id: string;
  name: string;
  company: string;
  needsInvoice: boolean;
  needsAgency: boolean;
};

/** Transportadoras que só geram etiqueta com a agência de postagem informada (a loja não envia). */
const AGENCY = /latam|azul|buslog/i;

/** Serviços oferecidos hoje. A lista é pública, sem token. Nulo se não vier. */
export async function listMelhorEnvioServices(
  options: { baseUrl?: string | undefined; send?: Send } = {},
): Promise<CarrierService[] | null> {
  try {
    const base = (options.baseUrl || PRODUCTION).replace(/\/+$/, "");
    const response = await (options.send ?? defaultSend)(
      new Request(`${base}/api/v2/me/shipment/services`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      }),
    );
    const body: unknown = response.ok ? await response.json() : null;
    if (!Array.isArray(body)) return null;
    return body.flatMap((entry): CarrierService[] => {
      const parsed = catalogEntry.safeParse(entry);
      if (!parsed.success || parsed.data.status !== "available") return [];
      const { id, name, company, requirements } = parsed.data;
      return [
        {
          id,
          name,
          company: company.name,
          needsInvoice: requirements.includes("invoice"),
          needsAgency: AGENCY.test(company.name),
        },
      ];
    });
  } catch {
    return null;
  }
}

/** Cotação no Melhor Envio. `userAgent` precisa identificar a loja e um e-mail. */
export function createMelhorEnvio(
  options: {
    token: string;
    originZip: string;
    services: string[];
    userAgent: string;
    baseUrl?: string | undefined;
    timeoutMs?: number;
  },
  send: Send = defaultSend,
): CarrierQuote {
  const url = `${(options.baseUrl || PRODUCTION).replace(/\/+$/, "")}/api/v2/me/shipment/calculate`;

  return async (zipCode, parcel) => {
    const response = await send(
      new Request(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.token}`,
          accept: "application/json",
          "content-type": "application/json",
          "user-agent": options.userAgent,
        },
        body: JSON.stringify({
          from: { postal_code: options.originZip },
          to: { postal_code: zipCode },
          package: {
            weight: parcel.weightGrams / 1000,
            length: parcel.lengthCm,
            width: parcel.widthCm,
            height: parcel.heightCm,
          },
          services: options.services.join(","),
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
      }),
    );
    if (!response.ok) throw new Error(`Melhor Envio respondeu HTTP ${response.status}`);

    const body: unknown = await response.json();
    if (!Array.isArray(body)) return [];
    return body.flatMap((entry): ShippingQuote[] => {
      const parsed = service.safeParse(entry);
      if (!parsed.success || parsed.data.error) return [];
      const { id, name, price, custom_price: custom, delivery_time: days, company } = parsed.data;
      const value = custom ?? price;
      if (value === undefined) return [];
      return [
        {
          id: `carrier:${id}`,
          // ".Package" sozinho não diz nada ao cliente.
          name: [company?.name, name ?? `Serviço ${id}`].filter(Boolean).join(" "),
          description: days ? `Entrega em até ${days} dias úteis` : "Prazo a calcular",
          cents: Math.round(value * 100),
        },
      ];
    });
  };
}
