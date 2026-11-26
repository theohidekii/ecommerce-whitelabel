/**
 * Operações de estoque. O saldo é a soma do histórico; o banco impede saldo
 * negativo e venda dupla. Aqui ficam a ordem das travas, a escolha dos lotes e
 * a repetição segura das operações.
 */
import { randomBytes } from "node:crypto";
import { allocateQuantity, quantityProblem } from "@skale/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { boolean, integer, pgView, bigint, text } from "drizzle-orm/pg-core";
import { orderItems, orders, products, productVariants, reservations, stockLedger, stockUnits } from "../schema";
import type { Db } from "./client";

/** Visão criada na migration de regras. */
const unitAvailability = pgView("stock_unit_availability", {
  stockUnitId: bigint("stock_unit_id", { mode: "number" }).notNull(),
  variantId: bigint("variant_id", { mode: "number" }).notNull(),
  code: text().notNull(),
  lotCode: text("lot_code"),
  sellable: boolean().notNull(),
  balance: integer().notNull(),
  reserved: integer().notNull(),
  available: integer().notNull(),
}).existing();

export type StockErrorCode =
  | "not_found"
  | "empty_order"
  | "unavailable"
  | "invalid_quantity"
  | "below_minimum"
  | "off_step"
  | "insufficient"
  | "already_sold"
  | "duplicate_code"
  | "reason_required";

export class StockError extends Error {
  override name = "StockError";
  constructor(
    readonly code: StockErrorCode,
    message: string,
    /** Item que causou o erro, quando houver. */
    readonly sku?: string,
  ) {
    super(message);
  }
}

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Nome da constraint violada, se o erro veio do banco. */
function constraintOf(error: unknown): string | undefined {
  const source = error instanceof Error && error.cause ? error.cause : error;
  return (source as { constraint?: string } | undefined)?.constraint;
}

// ---------------------------------------------------------------- entrada e ajuste

export async function findVariantUnit(db: Db, sku: string) {
  const [found] = await db
    .select({ variantId: productVariants.id, symbol: products.unitSymbol, scale: products.unitScale })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(productVariants.sku, sku));
  return found ?? null;
}

export async function findStockUnit(db: Db, code: string) {
  const [found] = await db
    .select({ id: stockUnits.id, symbol: products.unitSymbol, scale: products.unitScale })
    .from(stockUnits)
    .innerJoin(productVariants, eq(productVariants.id, stockUnits.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(stockUnits.code, code));
  return found ?? null;
}

const assertPositive = (quantity: number) => {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new StockError("invalid_quantity", "A quantidade precisa ser um inteiro positivo");
  }
};

/** Entrada de um lote novo. `quantity` em unidades de estoque. */
export async function receiveStock(
  db: Db,
  input: { sku: string; quantity: number; code?: string; lotCode?: string; location?: string; reason?: string },
) {
  assertPositive(input.quantity);
  const variant = await findVariantUnit(db, input.sku);
  if (!variant) throw new StockError("not_found", `SKU não encontrado: ${input.sku}`, input.sku);
  const code = input.code ?? `${input.sku}-${randomBytes(3).toString("hex").toUpperCase()}`;

  try {
    return await db.transaction(async (tx) => {
      const [unit] = await tx
        .insert(stockUnits)
        .values({
          variantId: variant.variantId,
          code,
          lotCode: input.lotCode ?? null,
          location: input.location ?? null,
        })
        .returning({ id: stockUnits.id, code: stockUnits.code });
      await tx.insert(stockLedger).values({
        stockUnitId: unit!.id,
        entryType: "receipt",
        quantity: input.quantity,
        reason: input.reason ?? null,
      });
      return unit!;
    });
  } catch (error) {
    if (constraintOf(error) === "stock_units_code_unique") {
      throw new StockError("duplicate_code", `Já existe um lote com o código ${code}`);
    }
    throw error;
  }
}

/** Perda (negativa) ou ajuste de contagem (qualquer sinal). Sempre com motivo. */
export async function adjustStock(
  db: Db,
  input: { code: string; quantity: number; type: "adjustment" | "loss"; reason: string },
) {
  if (!input.reason.trim()) throw new StockError("reason_required", "Informe o motivo");
  if (!Number.isInteger(input.quantity) || input.quantity === 0 || (input.type === "loss" && input.quantity > 0)) {
    throw new StockError("invalid_quantity", "Quantidade inválida: perda é negativa e ajuste não pode ser zero");
  }
  const unit = await findStockUnit(db, input.code);
  if (!unit) throw new StockError("not_found", `Lote não encontrado: ${input.code}`);

  try {
    await db.insert(stockLedger).values({
      stockUnitId: unit.id,
      entryType: input.type,
      quantity: input.quantity,
      reason: input.reason.trim(),
    });
  } catch (error) {
    if (constraintOf(error) === "stock_insufficient") {
      throw new StockError("insufficient", `O lote ${input.code} não tem essa quantidade`);
    }
    throw error;
  }
}

/** Bloqueia (defeito, conferência) ou libera um lote para venda. */
export async function setStockUnitSellable(db: Db, code: string, sellable: boolean) {
  const changed = await db
    .update(stockUnits)
    .set({ sellable })
    .where(eq(stockUnits.code, code))
    .returning({ id: stockUnits.id });
  if (changed.length === 0) throw new StockError("not_found", `Lote não encontrado: ${code}`);
}

/** Lotes em ordem de chegada, de um SKU ou de todos. */
export function listStock(db: Db, sku?: string) {
  return db
    .select({
      sku: productVariants.sku,
      productName: products.name,
      unitSymbol: products.unitSymbol,
      unitScale: products.unitScale,
      code: stockUnits.code,
      lotCode: stockUnits.lotCode,
      location: stockUnits.location,
      sellable: stockUnits.sellable,
      balance: unitAvailability.balance,
      reserved: unitAvailability.reserved,
      available: unitAvailability.available,
    })
    .from(stockUnits)
    .innerJoin(unitAvailability, eq(unitAvailability.stockUnitId, stockUnits.id))
    .innerJoin(productVariants, eq(productVariants.id, stockUnits.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(sku === undefined ? undefined : eq(productVariants.sku, sku))
    .orderBy(asc(productVariants.sku), asc(stockUnits.receivedAt), asc(stockUnits.id));
}

// ---------------------------------------------------------------- pedido

/**
 * Trava o pedido e depois os lotes de todos os itens, sempre em ordem de id:
 * duas operações nunca esperam uma pela outra em círculo.
 */
async function lockOrder(tx: Transaction, orderId: number) {
  const [order] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId)).for("update");
  if (!order) throw new StockError("not_found", `Pedido não encontrado: ${orderId}`);

  const items = await tx
    .select({
      id: orderItems.id,
      variantId: orderItems.variantId,
      quantity: orderItems.quantity,
      sku: productVariants.sku,
      active: sql<boolean>`${products.active} and ${productVariants.active}`,
      minQuantity: products.minQuantity,
      quantityStep: products.quantityStep,
      singleLot: products.singleLot,
    })
    .from(orderItems)
    .innerJoin(productVariants, eq(productVariants.id, orderItems.variantId))
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.variantId));

  if (items.length > 0) {
    await tx
      .select({ id: stockUnits.id })
      .from(stockUnits)
      .where(
        inArray(
          stockUnits.variantId,
          items.map((item) => item.variantId),
        ),
      )
      .orderBy(asc(stockUnits.id))
      .for("update");
  }
  return items;
}

type Item = Awaited<ReturnType<typeof lockOrder>>[number];

const itemIds = (items: Item[]) => items.map((item) => item.id);

async function hasSale(tx: Transaction, items: Item[]) {
  if (items.length === 0) return false;
  const found = await tx
    .select({ id: stockLedger.id })
    .from(stockLedger)
    .where(and(inArray(stockLedger.orderItemId, itemIds(items)), eq(stockLedger.entryType, "sale")))
    .limit(1);
  return found.length > 0;
}

async function release(tx: Transaction, items: Item[]) {
  if (items.length === 0) return 0;
  const released = await tx
    .update(reservations)
    .set({ status: "released" })
    .where(and(inArray(reservations.orderItemId, itemIds(items)), eq(reservations.status, "active")))
    .returning({ id: reservations.id });
  return released.length;
}

/** Substitui as reservas do pedido por novas. Os lotes já precisam estar travados. */
async function allocate(tx: Transaction, items: Item[], ttlMinutes: number) {
  await release(tx, items);
  const created = [];
  for (const item of items) {
    const lots = await tx
      .select({ id: unitAvailability.stockUnitId, available: unitAvailability.available })
      .from(unitAvailability)
      .innerJoin(stockUnits, eq(stockUnits.id, unitAvailability.stockUnitId))
      .where(eq(unitAvailability.variantId, item.variantId))
      .orderBy(asc(stockUnits.receivedAt), asc(stockUnits.id));
    const allocation = allocateQuantity(lots, item.quantity, item.singleLot);
    if (!allocation) throw new StockError("insufficient", `Estoque insuficiente para ${item.sku}`, item.sku);

    for (const part of allocation) {
      const [reservation] = await tx
        .insert(reservations)
        .values({
          ...part,
          orderItemId: item.id,
          expiresAt: sql`clock_timestamp() + make_interval(mins => ${ttlMinutes}::integer)`,
        })
        .returning();
      created.push(reservation!);
    }
  }
  return created;
}

/**
 * Reserva o estoque de todos os itens ao entrar no checkout: tudo ou nada.
 * Chamar de novo renova a reserva.
 */
export function reserveOrderStock(db: Db, orderId: number, ttlMinutes: number) {
  return db.transaction((tx) => reserveStockIn(tx, orderId, ttlMinutes));
}

/** As funções `...In` fazem o mesmo dentro de uma transação já aberta. */
export async function reserveStockIn(tx: Transaction, orderId: number, ttlMinutes: number) {
    const items = await lockOrder(tx, orderId);
    if (items.length === 0) throw new StockError("empty_order", "O pedido não tem itens");
    if (await hasSale(tx, items)) throw new StockError("already_sold", "O estoque deste pedido já foi baixado");

    for (const item of items) {
      if (!item.active) throw new StockError("unavailable", `${item.sku} não está à venda`, item.sku);
      const problem = quantityProblem(item.quantity, item);
      if (problem) {
        const code = problem === "invalid" ? "invalid_quantity" : problem;
        throw new StockError(code, `Quantidade não permitida para ${item.sku}`, item.sku);
      }
    }
    return allocate(tx, items, ttlMinutes);
}

/**
 * Baixa o estoque quando o pagamento é confirmado. Repetir não baixa de novo.
 * Se a reserva venceu, tenta reservar outra vez; sem estoque, falha com
 * `insufficient` e nada muda (o pedido precisa de atendimento).
 */
export function confirmOrderSale(db: Db, orderId: number) {
  return db.transaction((tx) => confirmSaleIn(tx, orderId));
}

export async function confirmSaleIn(tx: Transaction, orderId: number) {
    const items = await lockOrder(tx, orderId);
    if (items.length === 0) throw new StockError("empty_order", "O pedido não tem itens");
    if (await hasSale(tx, items)) return "already_confirmed" as const;

    const live = await tx
      .select()
      .from(reservations)
      .where(
        and(
          inArray(reservations.orderItemId, itemIds(items)),
          eq(reservations.status, "active"),
          sql`${reservations.expiresAt} > clock_timestamp()`,
        ),
      );
    const covered = items.every(
      (item) =>
        live.filter((r) => r.orderItemId === item.id).reduce((sum, r) => sum + r.quantity, 0) === item.quantity,
    );
    // Pedido pago: não revalida regra de venda, só o estoque.
    const held = covered ? live : await allocate(tx, items, 5);

    try {
      for (const reservation of held) {
        await tx.insert(stockLedger).values({
          stockUnitId: reservation.stockUnitId,
          entryType: "sale",
          quantity: -reservation.quantity,
          orderItemId: reservation.orderItemId,
          reservationId: reservation.id,
        });
        await tx.update(reservations).set({ status: "consumed" }).where(eq(reservations.id, reservation.id));
      }
    } catch (error) {
      if (constraintOf(error) === "stock_insufficient") {
        throw new StockError("insufficient", "O estoque reservado não está mais disponível");
      }
      throw error;
    }
    return "confirmed" as const;
}

async function returnSales(tx: Transaction, items: Item[], reason: string) {
  if (items.length === 0) return 0;
  const entries = await tx
    .select()
    .from(stockLedger)
    .where(
      and(inArray(stockLedger.orderItemId, itemIds(items)), inArray(stockLedger.entryType, ["sale", "return"])),
    );
  const returned = new Set(entries.filter((e) => e.entryType === "return").map((e) => e.reservationId));
  const pending = entries.filter((e) => e.entryType === "sale" && !returned.has(e.reservationId));
  for (const sale of pending) {
    await tx.insert(stockLedger).values({
      stockUnitId: sale.stockUnitId,
      entryType: "return",
      quantity: -sale.quantity,
      orderItemId: sale.orderItemId,
      reservationId: sale.reservationId,
      reason,
    });
  }
  return pending.length;
}

/** O cliente saiu do checkout: libera o que estava reservado. */
export function releaseOrderReservations(db: Db, orderId: number) {
  return db.transaction((tx) => releaseStockIn(tx, orderId));
}

export async function releaseStockIn(tx: Transaction, orderId: number) {
  return release(tx, await lockOrder(tx, orderId));
}

/** Devolve ao mesmo lote o que foi baixado. Repetir não devolve de novo. */
export function returnOrderStock(db: Db, orderId: number, reason: string) {
  return db.transaction(async (tx) => returnSales(tx, await lockOrder(tx, orderId), reason));
}

/** Cancelamento em qualquer momento: libera reservas e devolve baixas. */
export function cancelOrderStock(db: Db, orderId: number, reason: string) {
  return db.transaction((tx) => cancelStockIn(tx, orderId, reason));
}

export async function cancelStockIn(tx: Transaction, orderId: number, reason: string) {
  const items = await lockOrder(tx, orderId);
  await release(tx, items);
  await returnSales(tx, items, reason);
}

/** Encerra as reservas vencidas (elas já não contam no disponível). */
export async function releaseExpiredReservations(db: Db) {
  const result = await db.execute<{ released: number }>(sql`select release_expired_reservations() as released`);
  return result.rows[0]?.released ?? 0;
}
