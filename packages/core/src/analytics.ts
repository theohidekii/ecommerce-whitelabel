/**
 * Medição de audiência e consentimento (LGPD). Nenhum script de terceiros é
 * carregado sem o visitante aceitar, e nunca nas páginas cujo endereço é secreto.
 */

export type AnalyticsConfig = { ga4Id: string | null; metaPixelId: string | null };
export type ConsentCategory = "analytics" | "marketing";
/** Categoria ausente = ainda não perguntada. */
export type Consent = Partial<Record<ConsentCategory, boolean>>;

export const CONSENT_COOKIE = "consent";

/** Categorias que a loja realmente usa. Vazio: só há cookies necessários. */
export function consentCategories({ ga4Id, metaPixelId }: AnalyticsConfig): ConsentCategory[] {
  const categories: (ConsentCategory | null)[] = [ga4Id ? "analytics" : null, metaPixelId ? "marketing" : null];
  return categories.filter((category) => category !== null);
}

const letters: Record<ConsentCategory, string> = { analytics: "a", marketing: "m" };
const names = Object.keys(letters) as ConsentCategory[];

/** Ex.: `v1.a1.m0`. */
export function serializeConsent(consent: Consent) {
  const answered = names.filter((name) => consent[name] !== undefined);
  return ["v1", ...answered.map((name) => `${letters[name]}${consent[name] ? 1 : 0}`)].join(".");
}

export function parseConsent(value: string | undefined): Consent {
  const [version, ...parts] = (value ?? "").split(".");
  if (version !== "v1" || !parts.every((part) => /^[am][01]$/.test(part))) return {};
  return Object.fromEntries(
    parts.map((part) => [names.find((name) => letters[name] === part[0])!, part[1] === "1"]),
  );
}

export const needsConsentAnswer = (consent: Consent, categories: ConsentCategory[]) =>
  categories.some((category) => consent[category] === undefined);

/**
 * O endereço do pedido dá acesso a ele, e o painel mostra dados de clientes:
 * nada disso pode chegar a um serviço de medição.
 */
export const isPrivatePath = (path: string) => /^\/(pedido|admin|entrar|conta)(\/|$)/.test(path);

export type TrackedLine = { sku: string; name: string; totalCents: number };
export type EcommerceEventName = "view_item" | "add_to_cart" | "begin_checkout";

const metaNames: Record<EcommerceEventName, string> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
};

/**
 * Cada linha vai como uma unidade pelo valor dela: a loja vende também por
 * medida, e os serviços esperam quantidades inteiras.
 */
export const analyticsItems = (lines: TrackedLine[]) =>
  lines.map((line) => ({ item_id: line.sku, item_name: line.name, price: line.totalCents / 100, quantity: 1 }));

export function ecommerceEvent(name: EcommerceEventName, lines: TrackedLine[]) {
  const value = lines.reduce((sum, line) => sum + line.totalCents, 0) / 100;
  return {
    ga: { name, params: { currency: "BRL", value, items: analyticsItems(lines) } },
    meta: {
      name: metaNames[name],
      params: { currency: "BRL", value, content_type: "product", content_ids: lines.map((line) => line.sku) },
    },
  };
}

export type EcommerceEvent = ReturnType<typeof ecommerceEvent>;

/** Identificador do visitante no cookie `_ga` (`GA1.1.123.456` → `123.456`). */
export function gaClientId(cookie: string | undefined): string | null {
  return /^GA\d\.\d\.(\d{1,20}\.\d{1,20})$/.exec(cookie ?? "")?.[1] ?? null;
}
