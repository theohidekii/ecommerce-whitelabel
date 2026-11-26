"use server";

import { getOrderByToken, OrderError, reopenOrder } from "@skale/db/orders";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/action-form";
import { setCartToken } from "@/lib/cart";
import { getDb } from "@/lib/db";
import { orderHooks } from "@/lib/order-hooks";
import { allowVisitor } from "@/lib/rate-limit";
import { cancelOpenPayments, payOrder, PaymentError, syncOrderPayments } from "@/lib/payments";

const tokenOf = (form: FormData) => String(form.get("token") ?? "");

async function attempt(run: () => Promise<unknown>): Promise<ActionState> {
  try {
    await run();
  } catch (error) {
    if (error instanceof PaymentError || error instanceof OrderError) return { error: error.message };
    console.error(error);
    return { error: "Não foi possível completar agora. Tente de novo em instantes." };
  }
  refresh();
  return {};
}

const TOO_MANY = { error: "Muitas tentativas. Aguarde alguns minutos." };

export async function generatePixAction(_state: ActionState, form: FormData) {
  if (!(await allowVisitor("pay", 10, 10))) return TOO_MANY;
  return attempt(() => payOrder(tokenOf(form)));
}

export async function payCardAction(
  token: string,
  card: { token: string; paymentMethodId: string; installments: number; issuerId?: string },
) {
  // Limite baixo: evita teste de cartões roubados.
  if (!(await allowVisitor("card", 5, 10))) return TOO_MANY;
  return attempt(() =>
    payOrder(String(token), {
      token: String(card.token),
      paymentMethodId: String(card.paymentMethodId),
      installments: Math.min(24, Math.max(1, Math.trunc(Number(card.installments)) || 1)),
      ...(card.issuerId ? { issuerId: String(card.issuerId) } : {}),
    }),
  );
}

export async function syncAction(_state: ActionState, form: FormData) {
  if (!(await allowVisitor("sync", 60, 5))) return TOO_MANY;
  return attempt(async () => {
    const order = await getOrderByToken(getDb(), tokenOf(form));
    if (order) await syncOrderPayments(order);
  });
}

export async function reopenAction(_state: ActionState, form: FormData): Promise<ActionState> {
  if (!(await allowVisitor("reopen", 10, 10))) return TOO_MANY;
  const token = tokenOf(form);
  const result = await attempt(async () => {
    await cancelOpenPayments(token);
    await reopenOrder(getDb(), token, orderHooks);
    await setCartToken(token);
  });
  if (!result.error) redirect("/carrinho");
  return result;
}
