"use server";

import { consentCategories, lineTotalCents, normalizeZipCode, parseQuantity } from "@skale/core";
import type { Estimate } from "@/components/shipping-estimate";
import { getCurrentCart } from "@/lib/cart";
import { quoteCart } from "@/lib/shipping";
import {
  addToCart,
  applyCoupon,
  CartError,
  getCart,
  problemMessages,
  removeCartItem,
  removeCoupon,
  setCartQuantity,
} from "@skale/db/cart";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/action-form";
import { getCartToken, setCartToken } from "@/lib/cart";
import { getDb } from "@/lib/db";
import { allowVisitor } from "@/lib/rate-limit";
import { getStoreConfig } from "@/lib/store-config";
import { ADDED_COOKIE } from "@/lib/tracking-cookies";

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

const integer = (form: FormData, name: string) => Number(text(form, name)) || 0;

/** Erros esperados viram mensagem na tela; o resto é falha de verdade. */
async function attempt(run: () => Promise<unknown>): Promise<ActionState> {
  try {
    await run();
  } catch (error) {
    if (error instanceof CartError) return { error: error.message };
    throw error;
  }
  refresh();
  return {};
}

/** A quantidade é digitada na unidade de venda; a escala só converte o número. */
function quantity(form: FormData) {
  const parsed = parseQuantity(text(form, "quantity"), integer(form, "scale") || 1);
  if (parsed === null) throw new CartError("invalid_quantity", problemMessages.invalid_quantity);
  return parsed;
}

/** Avisa a medição de audiência (se houver) do que acabou de entrar no carrinho. */
async function announceAdded(token: string, variantId: number, added: number) {
  const store = await getStoreConfig();
  if (consentCategories(store.analytics).length === 0) return;
  const item = (await getCart(getDb(), token, store))?.items.find((entry) => entry.variantId === variantId);
  if (!item) return;
  const line = { sku: item.sku, name: item.name, totalCents: lineTotalCents({ ...item, quantity: added }) };
  (await cookies()).set(ADDED_COOKIE, JSON.stringify(line), {
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60,
  });
}

const TOO_MANY = "Muitas tentativas. Aguarde alguns minutos.";

export async function addItemAction(_state: ActionState, form: FormData): Promise<ActionState> {
  if (!(await allowVisitor("cart", 60, 5))) return { error: TOO_MANY };
  const result = await attempt(async () => {
    const variantId = integer(form, "variantId");
    const added = quantity(form);
    const { token } = await addToCart(getDb(), await getCartToken(), variantId, added);
    await setCartToken(token);
    await announceAdded(token, variantId, added);
  });
  if (!result.error) redirect("/carrinho");
  return result;
}

export async function updateItemAction(_state: ActionState, form: FormData) {
  return attempt(async () =>
    setCartQuantity(getDb(), await getCartToken(), integer(form, "itemId"), quantity(form)),
  );
}

export async function removeItemAction(_state: ActionState, form: FormData) {
  return attempt(async () => removeCartItem(getDb(), await getCartToken(), integer(form, "itemId")));
}

export async function applyCouponAction(_state: ActionState, form: FormData): Promise<ActionState> {
  // Evita que alguém descubra cupons por tentativa.
  if (!(await allowVisitor("coupon", 10, 10))) return { error: TOO_MANY };
  return attempt(async () => applyCoupon(getDb(), await getCartToken(), text(form, "code")));
}

export async function cartEstimateAction(zip: string): Promise<Estimate> {
  if (!(await allowVisitor("quote", 30, 5))) return { error: "Muitas consultas. Aguarde alguns minutos." };
  const zipCode = normalizeZipCode(String(zip));
  if (!zipCode) return { error: "CEP inválido." };
  const cart = await getCurrentCart();
  if (!cart || cart.items.length === 0) return { error: "Seu carrinho está vazio." };
  return { options: await quoteCart(cart, zipCode, await getStoreConfig()) };
}

export async function removeCouponAction() {
  return attempt(async () => removeCoupon(getDb(), await getCartToken()));
}
