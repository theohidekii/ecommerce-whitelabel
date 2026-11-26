"use server";

import { computeTotals, normalizeZipCode, parseCheckoutForm, type ShippingQuote } from "@skale/core";
import { CartError } from "@skale/db/cart";
import { placeOrder } from "@skale/db/orders";
import { StockError } from "@skale/db/stock";
import { lookupZipCode } from "@skale/integracoes";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCartToken, getCurrentCart } from "@/lib/cart";
import { getDb } from "@/lib/db";
import { orderHooks } from "@/lib/order-hooks";
import { payOrder, PaymentError } from "@/lib/payments";
import { allowVisitor, clientIp } from "@/lib/rate-limit";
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

export async function placeOrderAction(_state: CheckoutState, form: FormData): Promise<CheckoutState> {
  if (!(await allowVisitor("order", 8, 10))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  if (!(await verifyTurnstile(form, clientIp(await headers())))) {
    return { error: "Não foi possível confirmar que você é uma pessoa. Tente de novo." };
  }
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

  try {
    await placeOrder(
      getDb(),
      token,
      {
        data: parsed.data,
        quote,
        pricing: store.pricing,
        reservationTtlMinutes: store.reservationTtlMinutes,
      },
      orderHooks,
    );
  } catch (error) {
    if (error instanceof CartError) return { error: error.message };
    if (error instanceof StockError) return { error: `${error.message}. Ajuste o carrinho.` };
    throw error;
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
