/**
 * Envios no Melhor Envio. A loja só coloca o envio no CARRINHO da conta: o
 * pagamento da etiqueta é feito por uma pessoa, no site deles.
 */
import { z } from "zod";
import { send as defaultSend, type Send } from "./http";

export type ShipmentParty = {
  name: string;
  /** CPF (11 dígitos) ou CNPJ (14). */
  document: string;
  stateRegister?: string | null | undefined;
  phone: string;
  email: string;
  address: string;
  number: string;
  complement?: string | null | undefined;
  district: string;
  city: string;
  state: string;
  zipCode: string;
};

export type ShipmentInput = {
  serviceId: number;
  sender: ShipmentParty;
  recipient: ShipmentParty;
  products: { name: string; totalCents: number }[];
  parcel: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number };
  insuranceCents: number;
  /** Chave da NF-e; sem ela o envio vai com declaração de conteúdo. */
  invoiceKey: string | null;
};

const trackingEntry = z.object({
  status: z.string(),
  tracking: z.string().nullish(),
  melhorenvio_tracking: z.string().nullish(),
  posted_at: z.string().nullish(),
  delivered_at: z.string().nullish(),
  canceled_at: z.string().nullish(),
});

function party(data: ShipmentParty, commercial: boolean) {
  const company = data.document.length !== 11;
  return {
    name: data.name,
    document: company ? "" : data.document,
    company_document: company ? data.document : "",
    state_register: commercial ? (data.stateRegister ?? "") : "",
    phone: data.phone,
    email: data.email,
    address: data.address,
    number: data.number,
    complement: data.complement ?? "",
    district: data.district,
    city: data.city,
    state_abbr: data.state,
    country_id: "BR",
    postal_code: data.zipCode,
  };
}

export function createMelhorEnvioShipments(
  options: { token: string; userAgent: string; baseUrl?: string | undefined },
  send: Send = defaultSend,
) {
  const base = (options.baseUrl || "https://melhorenvio.com.br").replace(/\/+$/, "");

  async function post(path: string, body: unknown): Promise<unknown> {
    const response = await send(
      new Request(`${base}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.token}`,
          accept: "application/json",
          "content-type": "application/json",
          "user-agent": options.userAgent,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      }),
    );
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      // As mensagens de validação dizem o que corrigir; não repetem dados enviados.
      const errors = (data as { error?: unknown; errors?: unknown; message?: unknown } | null) ?? {};
      const detail = [errors.message, errors.error, errors.errors].filter(Boolean);
      const text = detail.flatMap((entry) =>
        typeof entry === "string" ? [entry] : Object.values(entry as object).flat(2).map(String),
      );
      throw new Error(`Melhor Envio respondeu HTTP ${response.status}: ${text.join(" ").slice(0, 300)}`);
    }
    return data;
  }

  return {
    /** Devolve o id do envio criado no carrinho. */
    async addToCart(input: ShipmentInput) {
      const commercial = !!input.invoiceKey;
      const data = await post("/api/v2/me/cart", {
        service: input.serviceId,
        from: party(input.sender, commercial),
        to: party(input.recipient, false),
        products: input.products.map((item) => ({
          name: item.name,
          quantity: "1",
          unitary_value: (item.totalCents / 100).toFixed(2),
        })),
        volumes: [
          {
            weight: input.parcel.weightGrams / 1000,
            length: input.parcel.lengthCm,
            width: input.parcel.widthCm,
            height: input.parcel.heightCm,
          },
        ],
        options: {
          insurance_value: input.insuranceCents / 100,
          receipt: false,
          own_hand: false,
          reverse: false,
          non_commercial: !commercial,
          ...(commercial ? { invoice: { key: input.invoiceKey } } : {}),
        },
      });
      return z.object({ id: z.string().min(1) }).parse(data).id;
    },

    async tracking(ids: string[]) {
      const data = await post("/api/v2/me/shipment/tracking", { orders: ids });
      const entries = Object.entries((data ?? {}) as Record<string, unknown>);
      return Object.fromEntries(
        entries.flatMap(([id, value]) => {
          const parsed = trackingEntry.safeParse(value);
          if (!parsed.success) return [];
          const { status, tracking, melhorenvio_tracking, posted_at, delivered_at, canceled_at } = parsed.data;
          const delivered = !!delivered_at || status === "delivered";
          return [
            [
              id,
              {
                status,
                tracking: tracking || melhorenvio_tracking || null,
                posted: delivered || !!posted_at || status === "posted",
                delivered,
                canceled: !!canceled_at || status === "canceled" || status === "cancelled",
              },
            ],
          ];
        }),
      );
    },
  };
}
