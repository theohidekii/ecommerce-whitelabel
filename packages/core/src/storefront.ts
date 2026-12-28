/** Vitrine: dados para buscadores, WhatsApp e parcelamento exibido. */

export function productJsonLd(input: {
  name: string;
  description: string | null;
  sku: string;
  brand: string | null;
  url: string | null;
  images: string[];
  priceCents: number;
  inStock: boolean;
  rating?: { average: number; total: number } | null | undefined;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    sku: input.sku,
    ...(input.description ? { description: input.description } : {}),
    ...(input.brand ? { brand: { "@type": "Brand", name: input.brand } } : {}),
    ...(input.images.length > 0 ? { image: input.images } : {}),
    ...(input.rating
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: input.rating.average, reviewCount: input.rating.total } }
      : {}),
    offers: {
      "@type": "Offer",
      priceCurrency: "BRL",
      price: (input.priceCents / 100).toFixed(2),
      availability: `https://schema.org/${input.inStock ? "InStock" : "OutOfStock"}`,
      ...(input.url ? { url: input.url } : {}),
    },
  };
}

/** JSON para dentro de `<script>`: sem `<`, nenhum texto do catálogo fecha o script. */
export const safeJsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/** `wa.me` com o código do Brasil, ou nulo se o texto não for um telefone. */
export function whatsappLink(number: string | null): string | null {
  const digits = (number ?? "").replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `https://wa.me/55${digits}`;
  return digits.length >= 12 && digits.length <= 15 ? `https://wa.me/${digits}` : null;
}

export type InstallmentRule = { interestFree: number; minInstallmentCents: number };

/** "Em até N vezes sem juros": só o que a loja declarou assumir. Nulo = não mostrar. */
export function installmentOffer(cents: number, rule: InstallmentRule) {
  const count = Math.min(rule.interestFree, Math.floor(cents / rule.minInstallmentCents));
  return count >= 2 ? { count, cents: Math.ceil(cents / count) } : null;
}
