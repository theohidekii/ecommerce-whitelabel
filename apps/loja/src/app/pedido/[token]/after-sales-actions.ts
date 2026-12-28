"use server";

import { AfterSalesError, requestReturn, submitReview } from "@skale/db/aftersales";
import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { getDb } from "@/lib/db";
import { allowVisitor } from "@/lib/rate-limit";

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

async function attempt(run: () => Promise<unknown>, message: string): Promise<ActionState> {
  if (!(await allowVisitor("after-sales", 20, 10))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  try {
    await run();
  } catch (error) {
    if (error instanceof AfterSalesError) return { error: error.message };
    throw error;
  }
  refresh();
  return { message };
}

export async function reviewAction(_state: ActionState, form: FormData) {
  return attempt(
    () =>
      submitReview(getDb(), text(form, "token"), {
        productId: Number(form.get("productId")) || 0,
        rating: Number(form.get("rating")),
        comment: text(form, "comment"),
      }),
    "Obrigado pela avaliação.",
  );
}

export async function returnAction(_state: ActionState, form: FormData) {
  return attempt(
    () =>
      requestReturn(getDb(), text(form, "token"), {
        kind: text(form, "kind") === "exchange" ? "exchange" : "return",
        reason: text(form, "reason"),
      }),
    "Pedido enviado. A loja vai responder.",
  );
}
