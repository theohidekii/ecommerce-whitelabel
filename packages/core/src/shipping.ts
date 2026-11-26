/**
 * Frete. Nada é fixo no código: origem, tabela, retirada e frete grátis vêm da
 * configuração `shipping.config` de cada loja.
 */
import { z } from "zod";

/** Só os 8 dígitos, ou nulo. */
export function normalizeZipCode(text: string): string | null {
  const trimmed = text.trim();
  return /^\d{5}-?\d{3}$/.test(trimmed) ? trimmed.replace("-", "") : null;
}

const zip = z.string().transform((value, context) => {
  const normalized = normalizeZipCode(value);
  if (normalized === null) {
    context.addIssue({ code: "custom", message: "CEP precisa ter 8 dígitos" });
    return z.NEVER;
  }
  return normalized;
});

const label = z.string().trim().min(1).max(80);

const tableRule = z
  .strictObject({
    /** Identifica o serviço; faixas de CEP com o mesmo id são alternativas. */
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    name: label,
    zipFrom: zip,
    zipTo: zip,
    days: label,
    bands: z.array(z.strictObject({ maxGrams: z.int().positive(), cents: z.int().min(0) })).min(1),
  })
  .refine((rule) => rule.zipFrom <= rule.zipTo, { message: "zipFrom precisa ser menor que zipTo" });

export const shippingConfigSchema = z.strictObject({
  originZip: zip.nullable().default(null),
  /** Ids de serviço do Melhor Envio (1 = PAC, 2 = SEDEX). */
  services: z.array(z.string().regex(/^\d{1,4}$/)).default(["1", "2"]),
  pickup: z.strictObject({ name: label, description: label }).nullable().default(null),
  /** Frete grátis a partir deste subtotal. */
  freeAboveCents: z.int().positive().nullable().default(null),
  /** Usada quando a transportadora não responde ou não está configurada. */
  table: z.array(tableRule).default([]),
});

export type ShippingConfig = z.output<typeof shippingConfigSchema>;

export type Parcel = { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number };

type ParcelLine = {
  quantity: number;
  unitScale: number;
  weightGramsPerUnit: number;
  packageLengthCm: number;
  packageWidthCm: number;
  packageHeightMmPerUnit: number;
};

/** Um pacote só: maior comprimento e largura, peso e altura somados. */
export function buildPackage(lines: readonly ParcelLine[]): Parcel {
  const sum = (value: (line: ParcelLine) => number) =>
    lines.reduce((total, line) => total + (value(line) * line.quantity) / line.unitScale, 0);
  return {
    weightGrams: Math.max(1, Math.ceil(sum((line) => line.weightGramsPerUnit))),
    lengthCm: Math.max(1, ...lines.map((line) => line.packageLengthCm)),
    widthCm: Math.max(1, ...lines.map((line) => line.packageWidthCm)),
    heightCm: Math.max(1, Math.ceil(sum((line) => line.packageHeightMmPerUnit) / 10)),
  };
}

/** Maior entre o peso real e o cubado (cm³ ÷ 6000 = kg). */
export function billableGrams({ weightGrams, lengthCm, widthCm, heightCm }: Parcel) {
  return Math.max(weightGrams, Math.ceil((lengthCm * widthCm * heightCm) / 6));
}

export type ShippingQuote = { id: string; name: string; description: string; cents: number };

export function tableQuotes(config: ShippingConfig, zipCode: string, grams: number): ShippingQuote[] {
  const quotes = new Map<string, ShippingQuote>();
  for (const rule of config.table) {
    if (quotes.has(rule.id) || zipCode < rule.zipFrom || zipCode > rule.zipTo) continue;
    const band = [...rule.bands].sort((a, b) => a.maxGrams - b.maxGrams).find((b) => grams <= b.maxGrams);
    if (band) {
      quotes.set(rule.id, { id: `table:${rule.id}`, name: rule.name, description: rule.days, cents: band.cents });
    }
  }
  return [...quotes.values()];
}

export type CarrierQuote = (zipCode: string, parcel: Parcel) => Promise<ShippingQuote[]>;

/** Opções para o cliente, da mais barata à mais cara. Vazio = não há como entregar. */
export async function quoteShipping(input: {
  config: ShippingConfig;
  zipCode: string;
  parcel: Parcel;
  subtotalCents: number;
  carrier?: CarrierQuote | undefined;
  onCarrierError?: (error: unknown) => void;
}): Promise<ShippingQuote[]> {
  const { config, zipCode, parcel, subtotalCents } = input;
  let quotes: ShippingQuote[] = [];
  if (input.carrier) {
    try {
      quotes = await input.carrier(zipCode, parcel);
    } catch (error) {
      input.onCarrierError?.(error);
    }
  }
  if (quotes.length === 0) quotes = tableQuotes(config, zipCode, billableGrams(parcel));

  // A ordem de inclusão desempata: entrega grátis aparece antes da retirada.
  if (config.freeAboveCents !== null && subtotalCents >= config.freeAboveCents) {
    quotes.push({ id: "free", name: "Frete grátis", description: "Prazo da entrega econômica", cents: 0 });
  }
  if (config.pickup) quotes.push({ id: "pickup", ...config.pickup, cents: 0 });
  return quotes.sort((a, b) => a.cents - b.cents);
}
