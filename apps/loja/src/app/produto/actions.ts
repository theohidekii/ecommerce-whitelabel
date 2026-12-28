"use server";

import { lineTotalCents, normalizeZipCode, parseQuantity, quantityProblem, variantPriceCents } from "@skale/core";
import { requestStockAlert } from "@skale/db/alerts";
import { headers } from "next/headers";
import type { ActionState } from "@/components/action-form";
import type { Estimate } from "@/components/shipping-estimate";
import { getProduct } from "@/lib/catalog";
import { getDb } from "@/lib/db";
import { accountsAvailable } from "@/lib/jobs";
import { allowVisitor, clientIp } from "@/lib/rate-limit";
import { quoteItems } from "@/lib/shipping";
import { getStoreConfig } from "@/lib/store-config";
import { verifyTurnstile } from "@/lib/turnstile";

/** Frete de um produto, sem pôr no carrinho. Preço e medidas saem sempre do banco. */
export async function quoteProductAction(slug: string, variantId: number, typed: string, zip: string): Promise<Estimate> {
  if (!(await allowVisitor("quote", 30, 5))) return { error: "Muitas consultas. Aguarde alguns minutos." };
  const zipCode = normalizeZipCode(String(zip));
  if (!zipCode) return { error: "CEP inválido." };
  const product = await getProduct(String(slug));
  const variant = product?.variants.find((entry) => entry.id === Number(variantId));
  if (!product || !variant) return { error: "Este produto não está mais à venda." };

  const quantity = parseQuantity(String(typed).slice(0, 20), product.unitScale) ?? product.minQuantity;
  // Quantidade fora da regra: cota o mínimo.
  const valid = quantityProblem(quantity, product) ? product.minQuantity : quantity;
  const item = { ...product, quantity: valid };
  const subtotalCents = lineTotalCents({
    unitPriceCents: variantPriceCents(variant, product),
    unitScale: product.unitScale,
    quantity: valid,
  });
  return { options: await quoteItems([item], subtotalCents, zipCode, await getStoreConfig()) };
}

export async function stockAlertAction(_state: ActionState, form: FormData): Promise<ActionState> {
  if (!(await allowVisitor("stock-alert", 5, 30))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  if (!(await verifyTurnstile(form, clientIp(await headers())))) {
    return { error: "Não foi possível confirmar que você é uma pessoa. Tente de novo." };
  }
  // O aviso vai por e-mail com o link do produto: precisa de servidor de e-mail e domínio.
  if (!(await accountsAvailable(getDb()))) return { error: "O aviso não está disponível nesta loja." };
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "E-mail inválido." };
  const result = await requestStockAlert(getDb(), Number(form.get("variantId")) || 0, email);
  if (result === "unavailable") return { error: "Este produto não está mais à venda." };
  if (result === "available") return { message: "Este produto já está disponível. Atualize a página." };
  if (result === "full") return { error: "Este e-mail já tem muitos avisos pendentes." };
  return { message: "Pronto. Vamos avisar por e-mail quando chegar." };
}
