"use server";

import { addFavorite, MAX_FAVORITES, removeFavorite } from "@skale/db/catalog";
import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { requireCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { allowVisitor } from "@/lib/rate-limit";

export async function favoriteAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const customer = await requireCustomer();
  if (!(await allowVisitor("favorite", 60, 5))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  const productId = Number(form.get("productId")) || 0;
  if (form.get("intent") === "remove") await removeFavorite(getDb(), customer.id, productId);
  else {
    const result = await addFavorite(getDb(), customer.id, productId);
    if (result === "unavailable") return { error: "Este produto não está mais à venda." };
    if (result === "full") return { error: `A lista aceita até ${MAX_FAVORITES} produtos. Remova algum.` };
  }
  refresh();
  return {};
}
