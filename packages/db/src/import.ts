/**
 * Importar e exportar o catálogo em planilha, uma linha por variante. A
 * importação é tudo ou nada, e usa as mesmas operações do painel.
 */
import { parseMoney, parseQuantity } from "@skale/core";
import { asc, eq, sql } from "drizzle-orm";
import { categories, products, productVariants } from "../schema";
import { AdminError, createProduct, saveVariant, updateProduct, type ProductInput } from "./admin";
import type { Db } from "./client";
import { receiveStock } from "./stock";

export const catalogColumns = [
  "sku",
  "produto",
  "categoria",
  "preco",
  "preco_de",
  "opcoes",
  "marca",
  "descricao",
  "peso_g",
  "comprimento_cm",
  "largura_cm",
  "altura_mm",
  "ativo",
  "entrada_estoque",
  "estoque_disponivel",
] as const;

type Column = (typeof catalogColumns)[number];
const MAX_ROWS = 2000;

const money = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));
const decimal = (value: number) => String(value).replace(".", ",");

export async function exportCatalog(db: Db): Promise<string[][]> {
  const rows = await db
    .select({ variant: productVariants, product: products, category: categories.name })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .orderBy(asc(products.name), asc(products.id), asc(productVariants.id));
  const { rows: stock } = await db.execute<{ id: string; available: number }>(
    sql`select variant_id as id, available from variant_availability`,
  );
  const available = new Map(stock.map((row) => [Number(row.id), Number(row.available)]));

  return [
    [...catalogColumns],
    ...rows.map(({ variant, product, category }) => [
      variant.sku,
      product.name,
      category,
      money(variant.priceCents ?? product.priceCents),
      money(product.compareAtPriceCents),
      Object.entries(variant.optionValues)
        .map(([name, value]) => `${name}: ${value}`)
        .join(" | "),
      product.brand ?? "",
      product.description,
      String(product.weightGramsPerUnit),
      String(product.packageLengthCm),
      String(product.packageWidthCm),
      String(product.packageHeightMmPerUnit),
      variant.active ? "sim" : "não",
      // Vazio de propósito: reimportar o arquivo não pode somar estoque de novo.
      "",
      decimal((available.get(variant.id) ?? 0) / product.unitScale),
    ]),
  ];
}

class Rollback extends Error {}

/** Só os campos que o painel edita: id, unidade e datas não são regravados. */
const editable = (p: typeof products.$inferSelect): ProductInput => ({
  categoryId: p.categoryId,
  name: p.name,
  shortDescription: p.shortDescription,
  description: p.description,
  brand: p.brand,
  priceCents: p.priceCents,
  compareAtPriceCents: p.compareAtPriceCents,
  pixDiscountBps: p.pixDiscountBps,
  specs: p.specs ?? {},
  featured: p.featured,
  active: p.active,
  minQuantity: p.minQuantity,
  quantityStep: p.quantityStep,
  singleLot: p.singleLot,
  weightGramsPerUnit: p.weightGramsPerUnit,
  packageLengthCm: p.packageLengthCm,
  packageWidthCm: p.packageWidthCm,
  packageHeightMmPerUnit: p.packageHeightMmPerUnit,
});

type Unit = { symbol: string; scale: number; min: number; step: number; singleLot: boolean };

export async function importCatalog(db: Db, actor: number, table: string[][], options: { unit: Unit; apply: boolean }) {
  const [header = [], ...lines] = table;
  const at = new Map(header.map((name, index) => [name.trim().toLowerCase(), index]));
  if (!at.has("sku")) throw new AdminError('A planilha precisa da coluna "sku" no cabeçalho.');
  if (lines.length > MAX_ROWS) throw new AdminError(`Envie até ${MAX_ROWS} linhas por vez.`);

  const result = { created: 0, updated: 0, errors: [] as { line: number; message: string }[] };
  try {
    await db.transaction(async (outer) => {
      for (const [index, cells] of lines.entries()) {
        const read = (column: Column) => (cells[at.get(column) ?? -1] ?? "").trim();
        try {
          // Uma transação por linha: um erro não derruba a conferência das outras.
          await outer.transaction(async (tx) => {
            const created = await importRow(tx as unknown as Db, actor, read, options.unit);
            result[created ? "created" : "updated"]++;
          });
        } catch (error) {
          if (!(error instanceof AdminError)) throw error;
          result.errors.push({ line: index + 2, message: error.message });
        }
      }
      if (!options.apply || result.errors.length > 0) throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return result;
}

/** Cria ou atualiza a variante de uma linha. Devolve verdadeiro se criou. */
async function importRow(db: Db, actor: number, read: (column: Column) => string, unit: Unit) {
  const sku = read("sku");
  if (!sku) throw new AdminError("Falta o SKU.");

  const amount = (column: Column) => {
    if (!read(column)) return null;
    const cents = parseMoney(read(column));
    if (cents === null || cents <= 0) throw new AdminError(`Valor inválido em "${column}".`);
    return cents;
  };
  const whole = (column: Column) => {
    if (!read(column)) return null;
    if (!/^\d{1,6}$/.test(read(column)) || Number(read(column)) <= 0) {
      throw new AdminError(`"${column}" precisa ser um número inteiro maior que zero.`);
    }
    return Number(read(column));
  };
  const flag = read("ativo").toLowerCase();
  if (flag && !["sim", "não", "nao"].includes(flag)) throw new AdminError('"ativo" é sim ou não.');
  const active = flag ? flag === "sim" : null;
  const optionValues = Object.fromEntries(
    read("opcoes")
      .split("|")
      .filter((part) => part.trim())
      .map((part) => {
        const [name, ...value] = part.split(":");
        if (!name?.trim() || !value.join(":").trim()) throw new AdminError('Opções no formato "Cor: Azul | Tamanho: M".');
        return [name.trim(), value.join(":").trim()] as const;
      }),
  );

  let category: number | null = null;
  if (read("categoria")) {
    const [found] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(sql`lower(${categories.name}) = lower(${read("categoria")})`);
    if (!found) throw new AdminError(`Categoria "${read("categoria")}" não existe. Crie no painel.`);
    category = found.id;
  }

  const price = amount("preco");
  const compareAt = amount("preco_de");
  const changes = {
    ...(read("produto") ? { name: read("produto") } : {}),
    ...(category ? { categoryId: category } : {}),
    ...(compareAt ? { compareAtPriceCents: compareAt } : {}),
    ...(read("marca") ? { brand: read("marca") } : {}),
    ...(read("descricao") ? { description: read("descricao") } : {}),
    ...(whole("peso_g") ? { weightGramsPerUnit: whole("peso_g")! } : {}),
    ...(whole("comprimento_cm") ? { packageLengthCm: whole("comprimento_cm")! } : {}),
    ...(whole("largura_cm") ? { packageWidthCm: whole("largura_cm")! } : {}),
    ...(whole("altura_mm") ? { packageHeightMmPerUnit: whole("altura_mm")! } : {}),
  };

  const [variant] = await db.select().from(productVariants).where(eq(productVariants.sku, sku));
  let scale = unit.scale;
  let created = false;

  if (variant) {
    const [product] = await db.select().from(products).where(eq(products.id, variant.productId));
    scale = product!.unitScale;
    const siblings = await db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.productId, variant.productId));
    // Produto de uma variante só: o preço é o do produto. Senão, o desta variante.
    const single = siblings.length === 1;
    await updateProduct(db, actor, product!.id, {
      ...editable(product!),
      ...changes,
      ...(single && price ? { priceCents: price } : {}),
    });
    await saveVariant(db, actor, product!.id, {
      id: variant.id,
      sku,
      options: Object.keys(optionValues).length > 0 ? optionValues : variant.optionValues,
      priceCents: price && !single ? (price === product!.priceCents ? null : price) : single ? null : variant.priceCents,
      active: active ?? variant.active,
    });
  } else {
    created = true;
    if (!read("produto")) throw new AdminError("SKU novo precisa do nome do produto.");
    const [same] = await db.select().from(products).where(sql`lower(${products.name}) = lower(${read("produto")})`);
    if (same) {
      scale = same.unitScale;
      if (Object.keys(optionValues).length === 0) {
        throw new AdminError('Já existe um produto com esse nome: preencha "opcoes" para criar outra variante.');
      }
      await saveVariant(db, actor, same.id, {
        sku,
        options: optionValues,
        priceCents: price && price !== same.priceCents ? price : null,
        active: active ?? true,
      });
    } else {
      const { weightGramsPerUnit, packageLengthCm, packageWidthCm, packageHeightMmPerUnit } = changes;
      if (!category || !price || !weightGramsPerUnit || !packageLengthCm || !packageWidthCm || !packageHeightMmPerUnit) {
        throw new AdminError("Produto novo precisa de categoria, preço, peso e as três medidas.");
      }
      const productId = await createProduct(
        db,
        actor,
        {
          categoryId: category,
          name: read("produto"),
          shortDescription: null,
          description: read("descricao") || read("produto"),
          brand: read("marca") || null,
          priceCents: price,
          compareAtPriceCents: compareAt,
          pixDiscountBps: null,
          specs: {},
          featured: false,
          active: true,
          minQuantity: unit.min,
          quantityStep: unit.step,
          singleLot: unit.singleLot,
          weightGramsPerUnit,
          packageLengthCm,
          packageWidthCm,
          packageHeightMmPerUnit,
        },
        { unit, sku },
      );
      const [first] = await db.select().from(productVariants).where(eq(productVariants.sku, sku));
      await saveVariant(db, actor, productId, {
        id: first!.id,
        sku,
        options: optionValues,
        priceCents: null,
        active: active ?? true,
      });
    }
  }

  if (read("entrada_estoque")) {
    const quantity = parseQuantity(read("entrada_estoque"), scale);
    if (quantity === null) throw new AdminError('Quantidade inválida em "entrada_estoque".');
    await receiveStock(db, { sku, quantity, reason: "Importação de planilha" });
  }
  return created;
}
