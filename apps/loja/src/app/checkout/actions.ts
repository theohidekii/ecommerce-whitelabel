"use server";

import {
  computeTotals,
  CONSENT_COOKIE,
  gaClientId,
  normalizeZipCode,
  parseCheckoutForm,
  parseConsent,
  type ShippingQuote,
} from "@skale/core";
import { CartError, checkoutBasis } from "@skale/db/cart";
import { saveAddress } from "@skale/db/customers";
import { placeOrder } from "@skale/db/orders";
import { StockError } from "@skale/db/stock";
import { lookupZipCode } from "@skale/integracoes";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCartToken, getCurrentCart } from "@/lib/cart";
import { getCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { orderHooks } from "@/lib/order-hooks";
import { payOrder, PaymentError } from "@/lib/payments";
import { allowVisitor, clientIp, rateLimit } from "@/lib/rate-limit";
import { quoteCart } from "@/lib/shipping";
import { getStoreConfig } from "@/lib/store-config";
import { verifyTurnstile } from "@/lib/turnstile";

export type ShippingOption = ShippingQuote & { pixTotalCents: number; cardTotalCents: number };

/** Endereço (se o ViaCEP souber) e opções de entrega com o total de cada forma de pagamento. */
export async function quoteAction(zipInput: string) {
  if (!(await allowVisitor("quote", 30, 5))) return { error: "Muitas consultas. Aguarde alguns minutos." as const };
  const zipCode = normalizeZipCode(String(zipInput));
  const cart = await getCurrentCart();
  if (!zipCode) return { error: "CEP inválido." as const };
  if (!cart || cart.items.length === 0) return { error: "Seu carrinho está vazio." as const };

  const store = await getStoreConfig();
  const [address, quotes] = await Promise.all([lookupZipCode(zipCode), quoteCart(cart, zipCode, store)]);
  const options: ShippingOption[] = quotes.map((quote) => {
    const total = (paymentMethod: "pix" | "card") =>
      computeTotals({
        items: cart.items,
        pricing: store.pricing,
        paymentMethod,
        couponDiscountCents: cart.totals.couponDiscountCents,
        shippingCents: quote.cents,
      }).totalCents;
    return { ...quote, pixTotalCents: total("pix"), cardTotalCents: total("card") };
  });
  return { address, options };
}

export type CheckoutState = { error?: string; fields?: Record<string, string> };

/**
 * Recusas que dizem algo sobre o e-mail digitado (cupom já usado, pedidos em
 * aberto). Poucas por hora, para ninguém testar uma lista de endereços.
 */
const MAX_REFUSALS = 3;

export async function placeOrderAction(_state: CheckoutState, form: FormData): Promise<CheckoutState> {
  if (!(await allowVisitor("order", 8, 10))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  const ip = clientIp(await headers());
  if (!(await verifyTurnstile(form, ip))) {
    return { error: "Não foi possível confirmar que você é uma pessoa. Tente de novo." };
  }
  const refusals = `checkout-refused:${ip}`;
  if (rateLimit.reached(refusals, MAX_REFUSALS)) return { error: "Muitas tentativas. Tente de novo mais tarde." };
  // Com a conta aberta, o pedido vai no e-mail dela: é por ele que aparece em "Meus pedidos".
  const customer = await getCustomer();
  if (customer) form.set("email", customer.email);
  const parsed = parseCheckoutForm(Object.fromEntries(form));
  if (!parsed.ok) return { error: "Confira os campos marcados.", fields: parsed.errors };

  const cart = await getCurrentCart();
  const token = await getCartToken();
  if (!cart || !token || cart.items.length === 0) return { error: "Seu carrinho está vazio." };

  // O preço do frete é cotado de novo aqui: o navegador só diz qual opção escolheu.
  const store = await getStoreConfig();
  const quotes = await quoteCart(cart, parsed.data.address.zipCode, store);
  const quote = quotes.find((option) => option.id === parsed.data.shippingId);
  if (!quote) return { error: "A opção de entrega mudou. Calcule o frete de novo." };

  // Só quem aceitou a análise tem a compra ligada à visita no Google Analytics.
  const jar = await cookies();
  const measured = store.analytics.ga4Id && parseConsent(jar.get(CONSENT_COOKIE)?.value).analytics;

  try {
    await placeOrder(
      getDb(),
      token,
      {
        data: parsed.data,
        quote,
        pricing: store.pricing,
        reservationTtlMinutes: store.reservationTtlMinutes,
        quotedBasis: checkoutBasis(cart.items, cart.totals.couponDiscountCents),
        client: ip === "desconhecido" ? null : ip,
        holdLimits: store.holdLimits,
        analyticsClientId: measured ? gaClientId(jar.get("_ga")?.value) : null,
      },
      orderHooks,
    );
  } catch (error) {
    if (error instanceof CartError) {
      if (error.code === "coupon_used" || error.code === "hold_limit") rateLimit(refusals, MAX_REFUSALS, 60 * 60_000);
      return { error: error.message };
    }
    if (error instanceof StockError) return { error: `${error.message}. Ajuste o carrinho.` };
    throw error;
  }

  if (customer) {
    // O pedido já existe: falhar ao guardar o endereço não pode atrapalhar a compra.
    await saveAddress(getDb(), customer.id, parsed.data.address).catch((error: unknown) =>
      console.error("Falha ao guardar o endereço", error),
    );
  }

  if (parsed.data.paymentMethod === "pix") {
    try {
      await payOrder(token);
    } catch (error) {
      // O pedido existe; a página dele permite tentar de novo.
      if (!(error instanceof PaymentError)) console.error(error);
    }
  }
  redirect(`/pedido/${token}`);
}
