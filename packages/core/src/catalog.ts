/** Regras de catálogo: o que a variante herda do produto, corte, filtros e imagens. */

export function variantPriceCents(
  variant: { pricePerMeterCents: number | null },
  product: { pricePerMeterCents: number },
) {
  return variant.pricePerMeterCents ?? product.pricePerMeterCents;
}

/** Texto próprio da variante, ou o do produto. Em branco conta como ausente. */
export function inheritText(own: string | null, fallback: string | null): string | null {
  return own?.trim() ? own : fallback?.trim() ? fallback : null;
}

export function inheritSpecs(
  own: Record<string, string> | null,
  fallback: Record<string, string> | null,
): Record<string, string> {
  return own && Object.keys(own).length > 0 ? own : (fallback ?? {});
}

export type CutRules = { minCm: number; stepCm: number };

export function cutRules(
  product: { minCutCm: number | null; cutStepCm: number | null },
  store: CutRules,
): CutRules {
  return { minCm: product.minCutCm ?? store.minCm, stepCm: product.cutStepCm ?? store.stepCm };
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatMoney = (cents: number) => money.format(cents / 100);

const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
export const formatLength = (cm: number) => (cm < 100 ? `${cm} cm` : `${decimal.format(cm / 100)} m`);

export const catalogSorts = ["name", "price_asc", "price_desc", "featured", "newest", "sale"] as const;
export type CatalogSort = (typeof catalogSorts)[number];

/** Valor de `ordem` na URL para cada ordenação. */
export const sortParams: Record<CatalogSort, string> = {
  name: "nome",
  price_asc: "menor-preco",
  price_desc: "maior-preco",
  featured: "destaques",
  newest: "novidades",
  sale: "promocoes",
};

export type CatalogQuery = {
  search: string | null;
  /** Slugs. */
  categories: string[];
  minPriceCents: number | null;
  maxPriceCents: number | null;
  onSale: boolean;
  inStock: boolean;
  featured: boolean;
  sort: CatalogSort;
  page: number;
};

export type SearchParams = Record<string, string | string[] | undefined>;

const MAX_PRICE_CENTS = 100_000_000;

function priceCents(value: string | undefined) {
  if (!value || !/^\d+([.,]\d{1,2})?$/.test(value.trim())) return null;
  const cents = Math.round(Number(value.trim().replace(",", ".")) * 100);
  return cents <= MAX_PRICE_CENTS ? cents : null;
}

/** Lê os filtros da URL. Valor inválido é ignorado, nunca gera erro. */
export function parseCatalogQuery(params: SearchParams): CatalogQuery {
  const all = (key: string) => [params[key] ?? []].flat();
  const first = (key: string) => all(key)[0];
  const page = first("pagina") ?? "";
  const sort = catalogSorts.find((option) => sortParams[option] === first("ordem"));

  return {
    search: first("busca")?.trim().slice(0, 100) || null,
    categories: [...new Set(all("categoria").filter((slug) => /^[a-z0-9-]{1,80}$/.test(slug)))].slice(0, 50),
    minPriceCents: priceCents(first("preco_min")),
    maxPriceCents: priceCents(first("preco_max")),
    onSale: first("promocao") === "1",
    inStock: first("estoque") === "1",
    featured: first("destaque") === "1",
    sort: sort ?? "name",
    page: /^[1-9]\d{0,4}$/.test(page) ? Number(page) : 1,
  };
}

export type ImageType = { contentType: "image/jpeg" | "image/png" | "image/webp"; extension: "jpg" | "png" | "webp" };

/** Decide o tipo pelo conteúdo, não pelo nome do arquivo. SVG fica de fora (pode conter script). */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  const startsWith = (signature: number[], offset = 0) =>
    signature.every((value, index) => bytes[offset + index] === value);
  if (startsWith([0xff, 0xd8, 0xff])) return { contentType: "image/jpeg", extension: "jpg" };
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { contentType: "image/png", extension: "png" };
  }
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return { contentType: "image/webp", extension: "webp" };
  }
  return null;
}

/** Endereço público de uma imagem guardada no R2, ou nulo se não houver como montar. */
export function publicImageUrl(baseUrl: string | undefined, key: string | null) {
  if (!baseUrl || !key) return null;
  return `${baseUrl.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}
