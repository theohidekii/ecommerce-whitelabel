import { z } from "zod";
import type { AnalyticsConfig } from "./analytics";
import { isValidDocument, normalizeDocument } from "./documents";
import type { InstallmentRule } from "./storefront";
import { shippingConfigSchema, type ShippingConfig } from "./shipping";

/**
 * Configuração de uma loja, lida de `store_settings`. Nada específico de cliente
 * fica no código: os padrões são neutros.
 *
 * Valor visual ou de texto inválido cai no padrão e gera um aviso (um erro de
 * digitação não derruba a loja). Regra de negócio inválida falha, para a loja
 * nunca cobrar ou cortar com um número que ninguém escolheu.
 */

const color = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "use cor hexadecimal, ex.: #112233");

const defaultTheme = {
  primary: "#1f2937",
  primaryForeground: "#ffffff",
  background: "#ffffff",
  foreground: "#111827",
  muted: "#f3f4f6",
  mutedForeground: "#4b5563",
  border: "#e5e7eb",
};

export type StoreTheme = typeof defaultTheme;

const themeColors = z.strictObject({
  primary: color.optional(),
  primaryForeground: color.optional(),
  background: color.optional(),
  foreground: color.optional(),
  muted: color.optional(),
  mutedForeground: color.optional(),
  border: color.optional(),
});

const text = z.string().trim().min(1);
/** Caminho do próprio site ou URL https. */
const imageUrl = z.union([z.string().regex(/^\/(?![/\\])/), z.url({ protocol: /^https$/ })]);
const basisPoints = z.int().min(0).max(10_000);
const positiveInt = z.int().positive();

/**
 * Unidade padrão dos produtos novos. `scale` = quantas unidades de estoque
 * formam uma unidade de venda; `min` e `step` são em unidades de estoque.
 */
const stockUnit = z.strictObject({
  symbol: z.string().trim().min(1).max(10),
  scale: z.int().min(1).max(1_000_000),
  min: positiveInt.default(1),
  step: positiveInt.default(1),
  singleLot: z.boolean().default(false),
});

const legalDocument = z
  .string()
  .refine(isValidDocument, "CNPJ ou CPF inválido")
  .transform(normalizeDocument);

/**
 * Quanto um visitante pode segurar sem pagar. Conta por e-mail e por endereço:
 * pedidos abertos com estoque reservado, fechamentos nas últimas 24 horas e, se
 * a loja quiser, o valor total em aberto (centavos).
 */
const holdLimits = z.strictObject({
  openOrders: positiveInt.default(3),
  dailyCheckouts: positiveInt.default(10),
  openCents: positiveInt.nullable().default(null),
});

export type HoldLimits = z.output<typeof holdLimits>;
export const defaultHoldLimits: HoldLimits = holdLimits.parse({});

/** Caminho do próprio site ou endereço https. */
// Sem tabulação ou quebra de linha: o navegador as apaga e "/\t/site" viraria "//site".
// eslint-disable-next-line no-control-regex
const linkUrl = z.union([z.string().regex(/^\/(?![/\\])[^\u0000-\u001f\u007f]*$/), z.url({ protocol: /^https$/ })]);

const banner = z.strictObject({
  image: imageUrl,
  title: z.string().trim().min(1).max(80),
  text: z.string().trim().max(200).optional(),
  link: linkUrl,
  button: z.string().trim().max(30).optional(),
});

/** Uma faixa de produtos na página inicial. */
const showcase = z.strictObject({
  title: z.string().trim().min(1).max(60),
  source: z.enum(["featured", "newest", "sale", "category"]),
  category: z.string().regex(/^[a-z0-9-]{1,80}$/).nullable().default(null),
  limit: z.int().min(1).max(12).default(4),
});

export type Banner = z.output<typeof banner>;
export type Showcase = z.output<typeof showcase>;
const defaultShowcases: Showcase[] = [{ title: "Destaques", source: "featured", category: null, limit: 3 }];

/** Remetente das etiquetas. */
const sender = z.strictObject({
  name: z.string().trim().min(1).max(100),
  document: legalDocument,
  stateRegister: z.string().trim().max(20).optional(),
  phone: z.string().trim().regex(/^\d{10,11}$/, "telefone só com números e DDD"),
  email: z.email(),
  address: z.string().trim().min(1).max(100),
  number: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(60).optional(),
  district: z.string().trim().min(1).max(60),
  city: z.string().trim().min(1).max(60),
  state: z.string().trim().regex(/^[A-Z]{2}$/),
  zipCode: z.string().trim().regex(/^\d{8}$/, "CEP só com números"),
});

export type Sender = z.output<typeof sender>;

const displaySettings = {
  /** Unidades de venda a partir das quais o estoque aparece como baixo. */
  "stock.low_alert": z.int().min(0).max(100_000),
  "shipping.sender": sender,
  "store.favicon_url": imageUrl,
  "home.banners": z.array(banner).max(5),
  "home.showcases": z.array(showcase).max(6),
  "store.name": text,
  "store.domain": text,
  "store.logo_url": imageUrl,
  "store.footer_text": text,
  "contact.email": z.email(),
  "contact.phone": text,
  "contact.whatsapp": text,
  "contact.address": text,
  "shipping.policy_text": text,
  "theme.colors": themeColors,
  "legal.name": text,
  "legal.document": legalDocument,
  "legal.privacy_text": text,
  "legal.terms_text": text,
  "legal.returns_text": text,
  // Identificadores de medição. O formato estrito impede que virem código na página.
  "analytics.ga4_id": z.string().trim().toUpperCase().regex(/^G-[A-Z0-9]{4,20}$/, "use o ID da métrica, ex.: G-ABC123DEF4"),
  "analytics.meta_pixel_id": z.string().trim().regex(/^\d{5,20}$/, "use só os números do Pixel"),
};

const ruleSettings = {
  "pricing.pix_discount_bps": basisPoints,
  "pricing.card_surcharge_bps": basisPoints,
  // Quantas parcelas a loja assume os juros (a conta do Mercado Pago precisa estar assim). 1 = não mostrar.
  "pricing.interest_free_installments": z.int().min(1).max(24),
  "pricing.min_installment_cents": positiveInt,
  "stock.unit": stockUnit,
  "shipping.config": shippingConfigSchema,
  "checkout.reservation_ttl_minutes": positiveInt,
  "checkout.hold_limits": holdLimits,
  // Zero desliga. O teto (30 dias) evita um número digitado errado.
  "checkout.cancel_unpaid_after_hours": z.int().min(0).max(720),
};

const settings = { ...displaySettings, ...ruleSettings };
type Settings = typeof settings;
export type SettingKey = keyof Settings;
export type SettingRow = { key: string; value: unknown };

export type StoreConfig = {
  name: string;
  domain: string | null;
  logoUrl: string | null;
  footerText: string | null;
  contact: { email: string | null; phone: string | null; whatsapp: string | null; address: string | null };
  shippingPolicyText: string | null;
  /** Identificação do fornecedor e textos que substituem os modelos legais. */
  legal: {
    name: string | null;
    document: string | null;
    texts: { privacy: string | null; terms: string | null; returns: string | null };
  };
  theme: StoreTheme;
  analytics: AnalyticsConfig;
  sender: Sender | null;
  lowStockAlert: number;
  faviconUrl: string | null;
  banners: Banner[];
  showcases: Showcase[];
  installments: InstallmentRule;
  /** Taxas em pontos-base: 100 = 1%. */
  pricing: { pixDiscountBps: number; cardSurchargeBps: number };
  /** Padrão para produtos novos; cada produto guarda a própria unidade. */
  stockUnit: z.output<typeof stockUnit>;
  reservationTtlMinutes: number;
  holdLimits: HoldLimits;
  /** Horas até cancelar um pedido sem pagamento; zero = nunca. */
  cancelUnpaidAfterHours: number;
  shipping: ShippingConfig;
  warnings: string[];
};

export type StoreEnv = { STORE_NAME?: string | undefined; STORE_DOMAIN?: string | undefined };

const explain = (key: string, error: z.ZodError) =>
  `${key}: ${error.issues.map((issue) => issue.message).join("; ")}`;

export function parseStoreConfig(rows: readonly SettingRow[], env: StoreEnv = {}): StoreConfig {
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const warnings: string[] = [];

  function read<K extends SettingKey>(key: K): z.output<Settings[K]> | undefined {
    if (!stored.has(key)) return undefined;
    const result = settings[key].safeParse(stored.get(key));
    if (result.success) return result.data as z.output<Settings[K]>;
    if (key in ruleSettings) throw new Error(explain(key, result.error));
    warnings.push(explain(key, result.error));
    return undefined;
  }

  const colors = Object.fromEntries(
    Object.entries(read("theme.colors") ?? {}).filter(([, value]) => value !== undefined),
  );

  return {
    name: read("store.name") ?? (env.STORE_NAME?.trim() || "Loja"),
    domain: read("store.domain") ?? (env.STORE_DOMAIN?.trim() || null),
    logoUrl: read("store.logo_url") ?? null,
    footerText: read("store.footer_text") ?? null,
    contact: {
      email: read("contact.email") ?? null,
      phone: read("contact.phone") ?? null,
      whatsapp: read("contact.whatsapp") ?? null,
      address: read("contact.address") ?? null,
    },
    shippingPolicyText: read("shipping.policy_text") ?? null,
    legal: {
      name: read("legal.name") ?? null,
      document: read("legal.document") ?? null,
      texts: {
        privacy: read("legal.privacy_text") ?? null,
        terms: read("legal.terms_text") ?? null,
        returns: read("legal.returns_text") ?? null,
      },
    },
    theme: { ...defaultTheme, ...colors },
    faviconUrl: read("store.favicon_url") ?? null,
    sender: read("shipping.sender") ?? null,
    lowStockAlert: read("stock.low_alert") ?? 5,
    banners: read("home.banners") ?? [],
    showcases: read("home.showcases") ?? defaultShowcases,
    installments: {
      interestFree: read("pricing.interest_free_installments") ?? 1,
      minInstallmentCents: read("pricing.min_installment_cents") ?? 500,
    },
    analytics: {
      ga4Id: read("analytics.ga4_id") ?? null,
      metaPixelId: read("analytics.meta_pixel_id") ?? null,
    },
    pricing: {
      pixDiscountBps: read("pricing.pix_discount_bps") ?? 0,
      cardSurchargeBps: read("pricing.card_surcharge_bps") ?? 0,
    },
    stockUnit: read("stock.unit") ?? { symbol: "un", scale: 1, min: 1, step: 1, singleLot: false },
    reservationTtlMinutes: read("checkout.reservation_ttl_minutes") ?? 30,
    holdLimits: read("checkout.hold_limits") ?? defaultHoldLimits,
    cancelUnpaidAfterHours: read("checkout.cancel_unpaid_after_hours") ?? 24,
    shipping: read("shipping.config") ?? shippingConfigSchema.parse({}),
    warnings,
  };
}

/** Validação estrita para gravar: recusa chave desconhecida e qualquer valor inválido. */
export function validateStoreSettings(input: Record<string, unknown>): SettingRow[] {
  const problems: string[] = [];
  const rows: SettingRow[] = [];
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(settings, key)) {
      problems.push(`${key}: chave desconhecida`);
      continue;
    }
    const result = settings[key as SettingKey].safeParse(value);
    if (result.success) rows.push({ key, value: result.data });
    else problems.push(explain(key, result.error));
  }
  if (problems.length > 0) throw new Error(`Configuração inválida:\n${problems.join("\n")}`);
  return rows;
}

/** Para escolher a versão de um logo que aparece sobre esta cor (`#rgb` ou `#rrggbb`). */
export function isDarkColor(hex: string) {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(full.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  // Abaixo deste brilho relativo, texto claro contrasta mais que texto escuro.
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue! < 0.179;
}

export function themeCssVariables(theme: StoreTheme): Record<string, string> {
  return Object.fromEntries(
    Object.entries(theme).map(([token, value]) => [
      `--store-${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
      value,
    ]),
  );
}

type LoaderOptions = {
  fetchSettings: () => Promise<readonly SettingRow[]>;
  ttlMs: number;
  env?: StoreEnv;
  now?: () => number;
};

/** Cache em memória: um deploy atende uma única loja. */
export function createStoreConfigLoader({ fetchSettings, ttlMs, env, now = Date.now }: LoaderOptions) {
  let cached: { config: Promise<StoreConfig>; expiresAt: number } | undefined;

  function load(): Promise<StoreConfig> {
    if (cached && now() < cached.expiresAt) return cached.config;
    const config = fetchSettings().then((rows) => {
      const parsed = parseStoreConfig(rows, env);
      for (const warning of parsed.warnings) console.warn(`[store_settings] ${warning}`);
      return parsed;
    });
    const entry = { config, expiresAt: now() + ttlMs };
    cached = entry;
    config.catch(() => {
      if (cached === entry) cached = undefined;
    });
    return config;
  }

  /** Depois de gravar uma mudança, para ela aparecer na hora. */
  load.reset = () => {
    cached = undefined;
  };
  return load;
}
