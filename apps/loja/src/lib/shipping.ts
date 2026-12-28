import "server-only";
import { buildPackage, quoteShipping, type ShippingQuote, type StoreConfig } from "@skale/core";
import type { CartView } from "@skale/db/cart";
import { createMelhorEnvio } from "@skale/integracoes";

/** Cotação do carrinho para um CEP, sempre calculada no servidor. */
export function quoteCart(cart: CartView, zipCode: string, store: StoreConfig) {
  return quoteItems(cart.items, cart.totals.subtotalCents - cart.totals.couponDiscountCents, zipCode, store);
}

export function quoteItems(
  items: Parameters<typeof buildPackage>[0],
  subtotalCents: number,
  zipCode: string,
  store: StoreConfig,
): Promise<ShippingQuote[]> {
  const token = process.env.MELHORENVIO_TOKEN;
  const { originZip, services } = store.shipping;
  const carrier =
    token && originZip && services.length > 0
      ? createMelhorEnvio({
          token,
          originZip,
          services,
          userAgent: `${store.name} (${store.contact.email ?? "sem e-mail"})`.replace(/[^\x20-\x7e]/g, ""),
          baseUrl: process.env.MELHORENVIO_BASE_URL,
        })
      : undefined;

  return quoteShipping({
    config: store.shipping,
    zipCode,
    parcel: buildPackage(items),
    subtotalCents,
    carrier,
    onCarrierError: (error) => console.warn("Cotação no Melhor Envio falhou; usando a tabela", error),
  });
}
