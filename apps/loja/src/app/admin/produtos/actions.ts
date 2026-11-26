"use server";

import { detectImageType, parseKeyValueLines, parseQuantity } from "@skale/core";
import {
  AdminError,
  createProduct,
  getAdminProduct,
  saveVariant,
  updateProduct,
  type ProductInput,
} from "@skale/db/admin";
import { addProductImage, removeProductImage, reorderProductImages, setCoverImage } from "@skale/db/catalog";
import { adjustStock, findStockUnit, receiveStock, setStockUnitSellable } from "@skale/db/stock";
import { createR2Storage, r2ConfigFromEnv } from "@skale/integracoes";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/action-form";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

function productInput(form: FormData, scale: number): ProductInput {
  const read = fields(form);
  return {
    categoryId: read.integer("categoryId", "Categoria"),
    name: read.text("name"),
    shortDescription: read.optional("shortDescription"),
    description: read.text("description"),
    brand: read.optional("brand"),
    priceCents: read.money("price", "Preço"),
    compareAtPriceCents: read.optionalMoney("compareAt", 'Preço "de"'),
    pixDiscountBps: read.optionalPercent("pixDiscount", "Desconto no PIX"),
    specs: parseKeyValueLines(read.text("specs")),
    featured: read.flag("featured"),
    active: read.flag("active"),
    minQuantity: read.quantity("minQuantity", "Quantidade mínima", scale),
    quantityStep: read.quantity("quantityStep", "Passo", scale),
    singleLot: read.flag("singleLot"),
    weightGramsPerUnit: read.integer("weight", "Peso"),
    packageLengthCm: read.integer("length", "Comprimento"),
    packageWidthCm: read.integer("width", "Largura"),
    packageHeightMmPerUnit: read.integer("height", "Altura"),
  };
}

export async function createProductAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser("catalog");
  let id = 0;
  const result = await attempt(async () => {
    const read = fields(form);
    const unit = { symbol: read.text("unitSymbol").slice(0, 10), scale: read.integer("unitScale", "Escala") };
    if (!unit.symbol || unit.scale < 1) throw new AdminError("Confira a unidade de venda.");
    id = await createProduct(getDb(), user.id, productInput(form, unit.scale), { unit, sku: read.text("sku") });
  });
  if (!result.error) redirect(`/admin/produtos/${id}`);
  return result;
}

/** Produto do formulário; a escala vem sempre do banco. */
async function target(form: FormData) {
  const id = Number(form.get("productId"));
  const product = Number.isSafeInteger(id) ? await getAdminProduct(getDb(), id) : null;
  if (!product) throw new AdminError("Produto não encontrado.");
  return product;
}

export async function updateProductAction(_state: ActionState, form: FormData) {
  const user = await requireUser("catalog");
  return attempt(async () => {
    const product = await target(form);
    await updateProduct(getDb(), user.id, product.id, productInput(form, product.unitScale));
  });
}

export async function saveVariantAction(_state: ActionState, form: FormData) {
  const user = await requireUser("catalog");
  return attempt(async () => {
    const product = await target(form);
    const read = fields(form);
    const id = read.optionalInteger("variantId", "Variante");
    await saveVariant(getDb(), user.id, product.id, {
      ...(id === null ? {} : { id }),
      sku: read.text("sku"),
      options: parseKeyValueLines(read.text("options")),
      priceCents: read.optionalMoney("price", "Preço"),
      active: read.flag("active"),
    });
  });
}

// ---------------------------------------------------------------- estoque

export async function receiveStockAction(_state: ActionState, form: FormData) {
  const user = await requireUser("catalog");
  return attempt(async () => {
    const product = await target(form);
    const read = fields(form);
    const sku = product.variants.find((v) => v.sku === read.text("sku"))?.sku;
    if (!sku) throw new AdminError("Variante não encontrada.");
    const code = read.optional("code");
    const lotCode = read.optional("lotCode");
    await receiveStock(getDb(), {
      sku,
      quantity: read.quantity("quantity", "Quantidade", product.unitScale),
      reason: `Entrada pelo painel (usuário ${user.id})`,
      ...(code ? { code } : {}),
      ...(lotCode ? { lotCode } : {}),
    });
  });
}

export async function adjustStockAction(_state: ActionState, form: FormData) {
  const user = await requireUser("catalog");
  return attempt(async () => {
    const read = fields(form);
    const code = read.text("code");
    const unit = await findStockUnit(getDb(), code);
    if (!unit) throw new AdminError("Lote não encontrado.");
    const kind = read.text("kind");
    const size = parseQuantity(read.text("quantity"), unit.scale);
    if (size === null) throw new AdminError('Confira o campo "Quantidade".');
    const reason = read.text("reason");
    await adjustStock(getDb(), {
      code,
      quantity: kind === "increase" ? size : -size,
      type: kind === "loss" ? "loss" : "adjustment",
      reason: reason && `${reason} (usuário ${user.id})`,
    });
  });
}

export async function toggleLotAction(_state: ActionState, form: FormData) {
  await requireUser("catalog");
  return attempt(() => setStockUnitSellable(getDb(), String(form.get("code")), form.get("sellable") === "true"));
}

// ---------------------------------------------------------------- imagens

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function storage() {
  try {
    return createR2Storage(r2ConfigFromEnv(process.env));
  } catch {
    throw new AdminError("O armazenamento de imagens (R2) não está configurado.");
  }
}

export async function uploadImageAction(_state: ActionState, form: FormData) {
  await requireUser("catalog");
  return attempt(async () => {
    const product = await target(form);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new AdminError("Escolha uma imagem.");
    if (file.size > MAX_IMAGE_BYTES) throw new AdminError("O limite é de 10 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = detectImageType(bytes);
    if (!type) throw new AdminError("Use JPEG, PNG ou WebP.");

    const r2 = storage();
    const storageKey = `products/${product.id}/${randomUUID()}.${type.extension}`;
    await r2.put(storageKey, bytes, type.contentType);
    try {
      await addProductImage(getDb(), { productId: product.id, storageKey, altText: null });
    } catch (error) {
      await r2.delete(storageKey);
      throw error;
    }
  });
}

export async function imageAction(_state: ActionState, form: FormData) {
  await requireUser("catalog");
  return attempt(async () => {
    const product = await target(form);
    const imageId = Number(form.get("imageId"));
    const intent = String(form.get("intent"));
    if (intent === "cover") await setCoverImage(getDb(), product.id, imageId);
    if (intent === "remove") {
      const r2 = storage();
      const key = await removeProductImage(getDb(), product.id, imageId);
      if (key) await r2.delete(key);
    }
    if (intent === "up" || intent === "down") {
      const ids = product.images.map((image) => image.id);
      const from = ids.indexOf(imageId);
      const to = intent === "up" ? from - 1 : from + 1;
      if (from < 0 || to < 0 || to >= ids.length) return;
      [ids[from], ids[to]] = [ids[to]!, ids[from]!];
      await reorderProductImages(getDb(), product.id, ids);
    }
  });
}
