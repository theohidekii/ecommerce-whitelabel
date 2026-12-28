/**
 * Pós-venda. O cliente age pelo link secreto do pedido; a loja, pelo painel
 * (quem chama já conferiu a permissão).
 */
import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  auditLog,
  orderItems,
  orders,
  payments,
  productReviews,
  products,
  refunds,
  returnRequests,
  shipments,
} from "../schema";
import { isToken, type Transaction } from "./cart";
import type { Db } from "./client";
import { advanceOrder, type OrderHooks } from "./orders";

export class AfterSalesError extends Error {
  override name = "AfterSalesError";
}

const audit = (tx: Transaction, entityType: string, entityId: number | string, action: string, data: unknown, actor: number | null = null) =>
  tx.insert(auditLog).values({ entityType, entityId: String(entityId), action, data, actorUserId: actor });

async function orderByToken(tx: Transaction, token: string | null, lock = false) {
  if (!isToken(token)) throw new AfterSalesError("Pedido não encontrado.");
  const query = tx.select().from(orders).where(and(eq(orders.guestToken, token), ne(orders.status, "cart")));
  const [order] = await (lock ? query.for("update") : query);
  if (!order) throw new AfterSalesError("Pedido não encontrado.");
  return order;
}

// ---------------------------------------------------------------- avaliações

/** Produtos deste pedido entregue que ainda não foram avaliados. */
export async function reviewableItems(db: Db, token: string | null) {
  if (!isToken(token)) return [];
  const { rows } = await db.execute<{ productId: string; name: string }>(sql`
    select distinct i.product_id as "productId", p.name
    from orders o
    join order_items i on i.order_id = o.id
    join products p on p.id = i.product_id
    where o.guest_token = ${token} and o.status = 'delivered'
      and not exists (select 1 from product_reviews r where r.order_id = o.id and r.product_id = i.product_id)
    order by p.name`);
  return rows.map((row) => ({ productId: Number(row.productId), name: row.name }));
}

/** "Maria da Silva" → "Maria S." */
function publicName(name: string | null) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const last = parts.length > 1 ? ` ${parts.at(-1)![0]!.toUpperCase()}.` : "";
  return `${parts[0] ?? "Cliente"}${last}`;
}

export function submitReview(
  db: Db,
  token: string | null,
  input: { productId: number; rating: number; comment?: string | null },
) {
  return db.transaction(async (tx) => {
    const order = await orderByToken(tx, token, true);
    if (order.status !== "delivered") throw new AfterSalesError("A avaliação abre depois da entrega.");
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new AfterSalesError("Escolha uma nota de 1 a 5.");
    }
    const [bought] = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(and(eq(orderItems.orderId, order.id), eq(orderItems.productId, input.productId)));
    if (!bought) throw new AfterSalesError("Este produto não faz parte do pedido.");
    const [created] = await tx
      .insert(productReviews)
      .values({
        orderId: order.id,
        productId: input.productId,
        rating: input.rating,
        comment: input.comment?.trim().slice(0, 1000) || null,
        authorName: publicName(order.customerName),
      })
      .onConflictDoNothing()
      .returning({ id: productReviews.id });
    if (!created) throw new AfterSalesError("Você já avaliou este produto.");
  });
}

export async function listProductReviews(db: Db, productId: number, limit = 10) {
  const approved = and(eq(productReviews.productId, productId), eq(productReviews.status, "approved"));
  const [summary] = await db
    .select({ total: sql<number>`count(*)::int`, average: sql<number>`coalesce(avg(${productReviews.rating}), 0)::float` })
    .from(productReviews)
    .where(approved);
  const reviews = await db.select().from(productReviews).where(approved).orderBy(desc(productReviews.id)).limit(limit);
  return { total: summary!.total, average: Math.round(summary!.average * 10) / 10, reviews };
}

/** Fila de moderação do painel. */
export function listReviewsForModeration(db: Db, status: "pending" | "approved" | "rejected") {
  return db
    .select({ review: productReviews, productName: products.name })
    .from(productReviews)
    .innerJoin(products, eq(products.id, productReviews.productId))
    .where(eq(productReviews.status, status))
    .orderBy(desc(productReviews.id))
    .limit(100);
}

export function moderateReview(db: Db, id: number, status: "approved" | "rejected", actor: number) {
  return db.transaction(async (tx) => {
    const [changed] = await tx
      .update(productReviews)
      .set({ status })
      .where(eq(productReviews.id, id))
      .returning({ id: productReviews.id });
    if (!changed) throw new AfterSalesError("Avaliação não encontrada.");
    await audit(tx, "review", id, `review_${status}`, null, actor);
  });
}

// ---------------------------------------------------------------- trocas e devoluções

/** Cobre o maior prazo do Código de Defesa do Consumidor (defeito em produto durável). */
export const RETURN_WINDOW_DAYS = 90;

export function requestReturn(db: Db, token: string | null, input: { kind: "return" | "exchange"; reason: string }) {
  return db.transaction(async (tx) => {
    const order = await orderByToken(tx, token, true);
    if (order.status !== "shipped" && order.status !== "delivered") {
      throw new AfterSalesError("Troca ou devolução abre depois do envio. Antes disso, fale com a loja.");
    }
    if (order.deliveredAt && order.deliveredAt.getTime() < Date.now() - RETURN_WINDOW_DAYS * 86_400_000) {
      throw new AfterSalesError("O prazo pelo site terminou. Fale com a loja.");
    }
    const reason = input.reason.trim().slice(0, 1000);
    if (reason.length < 10) throw new AfterSalesError("Conte o motivo com pelo menos 10 caracteres.");
    const [created] = await tx
      .insert(returnRequests)
      .values({ orderId: order.id, kind: input.kind === "exchange" ? "exchange" : "return", reason })
      .onConflictDoNothing()
      .returning({ id: returnRequests.id });
    if (!created) throw new AfterSalesError("Já existe um pedido de troca ou devolução em andamento.");
    await audit(tx, "order", order.id, "return_requested", { returnId: created.id });
    return created.id;
  });
}

export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "finished";

const returnSteps: Record<ReturnStatus, ReturnStatus[]> = {
  requested: ["approved", "rejected"],
  approved: ["received", "rejected"],
  received: ["finished"],
  rejected: [],
  finished: [],
};
export const nextReturnSteps = (status: ReturnStatus) => returnSteps[status];

export function updateReturn(
  db: Db,
  id: number,
  status: ReturnStatus,
  note: string | null,
  actor: number,
  notify?: (tx: Transaction, returnId: number) => Promise<void>,
) {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(returnRequests).where(eq(returnRequests.id, id)).for("update");
    if (!current) throw new AfterSalesError("Solicitação não encontrada.");
    if (!returnSteps[current.status].includes(status)) throw new AfterSalesError("Essa mudança não é permitida agora.");
    await tx
      .update(returnRequests)
      .set({ status, storeNote: note?.trim().slice(0, 1000) || current.storeNote })
      .where(eq(returnRequests.id, id));
    await audit(tx, "order", current.orderId, `return_${status}`, { returnId: id }, actor);
    await notify?.(tx, id);
  });
}

export function listOrderReturns(db: Db, orderId: number) {
  return db.select().from(returnRequests).where(eq(returnRequests.orderId, orderId)).orderBy(desc(returnRequests.id));
}

export async function getReturn(db: Db, id: number) {
  const [found] = await db
    .select({ request: returnRequests, email: orders.customerEmail, token: orders.guestToken })
    .from(returnRequests)
    .innerJoin(orders, eq(orders.id, returnRequests.orderId))
    .where(eq(returnRequests.id, id));
  return found ?? null;
}

export function listOpenReturns(db: Db) {
  return db
    .select({ request: returnRequests, customerName: orders.customerName })
    .from(returnRequests)
    .innerJoin(orders, eq(orders.id, returnRequests.orderId))
    .where(inArray(returnRequests.status, ["requested", "approved", "received"]))
    .orderBy(asc(returnRequests.id));
}

// ---------------------------------------------------------------- reembolso

/** Pagamentos aprovados do pedido, com o que ainda pode ser devolvido de cada um. */
export async function listRefundable(db: Db | Transaction, orderId: number) {
  const paid = await db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, orderId), eq(payments.status, "paid")))
    .orderBy(asc(payments.id));
  const done = await db.select().from(refunds).where(and(eq(refunds.orderId, orderId), ne(refunds.status, "failed")));
  return paid
    .filter((payment) => payment.providerPaymentId)
    .map((payment) => ({
      id: payment.id,
      method: payment.method,
      providerPaymentId: payment.providerPaymentId!,
      amountCents: payment.amountCents,
      remainingCents:
        payment.amountCents -
        done.filter((r) => r.paymentId === payment.id).reduce((sum, r) => sum + r.amountCents, 0),
    }));
}

/**
 * Reserva o valor antes de falar com o gateway, com o pedido travado: dois
 * cliques não devolvem mais do que foi pago. `amountCents` nulo = tudo o que resta.
 */
export function startRefund(db: Db, orderId: number, paymentId: number, amountCents: number | null, actor: number) {
  return db.transaction(async (tx) => {
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId)).for("update");
    const payment = (await listRefundable(tx, orderId)).find((entry) => entry.id === paymentId);
    if (!payment) throw new AfterSalesError("Pagamento não encontrado ou não pode ser reembolsado.");
    const amount = amountCents ?? payment.remainingCents;
    if (!Number.isInteger(amount) || amount <= 0 || amount > payment.remainingCents) {
      throw new AfterSalesError("O valor passa do que ainda pode ser devolvido.");
    }
    const [refund] = await tx
      .insert(refunds)
      .values({ orderId, paymentId, amountCents: amount, idempotencyKey: randomUUID(), actorUserId: actor })
      .returning();
    await audit(tx, "order", orderId, "refund_requested", { amountCents: amount }, actor);
    return {
      id: refund!.id,
      amountCents: amount,
      idempotencyKey: refund!.idempotencyKey,
      providerPaymentId: payment.providerPaymentId,
      full: amount === payment.amountCents,
    };
  });
}

/** `failed` só quando o gateway recusou de fato; sem resposta, o valor continua reservado. */
export async function finishRefund(db: Db, id: number, status: "done" | "failed") {
  await db.update(refunds).set({ status }).where(eq(refunds.id, id));
}

// ---------------------------------------------------------------- envio

/** Peso e medidas atuais dos produtos do pedido, para montar o pacote. */
export function listShipmentItems(db: Db, orderId: number) {
  return db
    .select({
      quantity: orderItems.quantity,
      unitScale: orderItems.unitScale,
      weightGramsPerUnit: products.weightGramsPerUnit,
      packageLengthCm: products.packageLengthCm,
      packageWidthCm: products.packageWidthCm,
      packageHeightMmPerUnit: products.packageHeightMmPerUnit,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, orderId));
}

export async function getShipment(db: Db, orderId: number) {
  const [found] = await db.select().from(shipments).where(eq(shipments.orderId, orderId));
  return found ?? null;
}

/** Reserva o pedido antes de chamar a transportadora: não nascem dois envios. */
export async function createShipment(db: Db, orderId: number, serviceId: number, create: () => Promise<string>) {
  const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  if (order?.status !== "paid") throw new AfterSalesError("Só um pedido pago e ainda não enviado pode gerar envio.");
  const [row] = await db
    .insert(shipments)
    .values({ orderId, serviceId })
    .onConflictDoNothing()
    .returning({ id: shipments.id });
  if (!row) throw new AfterSalesError("Este pedido já tem um envio.");
  try {
    await db.update(shipments).set({ providerId: await create() }).where(eq(shipments.id, row.id));
  } catch (error) {
    await db.delete(shipments).where(eq(shipments.id, row.id));
    throw error;
  }
}

/** Apaga o registro para gerar outro (o envio antigo é cancelado no site da transportadora). */
export async function removeShipment(db: Db, orderId: number) {
  await db.delete(shipments).where(eq(shipments.orderId, orderId));
}

export function listOpenShipments(db: Db) {
  return db
    .select({ id: shipments.id, orderId: shipments.orderId, providerId: shipments.providerId })
    .from(shipments)
    .innerJoin(orders, eq(orders.id, shipments.orderId))
    .where(and(inArray(orders.status, ["paid", "shipped"]), sql`${shipments.providerId} is not null`))
    .orderBy(asc(shipments.updatedAt))
    .limit(100);
}

export type TrackingInfo = {
  status: string;
  tracking: string | null;
  posted: boolean;
  delivered: boolean;
  canceled: boolean;
};

/** Leva o pedido adiante conforme o que a transportadora informa. Repetir não faz nada. */
export async function applyTracking(
  db: Db,
  shipment: { id: number; orderId: number },
  info: TrackingInfo,
  hooks: OrderHooks = {},
) {
  await db.update(shipments).set({ status: info.status, tracking: info.tracking }).where(eq(shipments.id, shipment.id));
  const status = async () =>
    (await db.select({ status: orders.status }).from(orders).where(eq(orders.id, shipment.orderId)))[0]?.status;
  const input = { trackingCode: info.tracking, actorUserId: null };
  if (info.canceled) return;
  if ((info.posted || info.delivered) && (await status()) === "paid") {
    await advanceOrder(db, shipment.orderId, "shipped", input, hooks);
  }
  if (info.delivered && (await status()) === "shipped") {
    await advanceOrder(db, shipment.orderId, "delivered", input, hooks);
  }
}

// ---------------------------------------------------------------- link do pedido

const LINKS_PER_HOUR = 3;

/** Pedidos para reenviar ao e-mail digitado; vazio se não houver ou se pediu demais. */
export function claimOrderLinks(db: Db, address: string) {
  const email = address.trim().toLowerCase();
  const key = createHash("sha256").update(email).digest("hex");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`links:${key}`}, 0))`);
    const { rows } = await tx.execute<{ total: number }>(sql`
      select count(*)::int as total from audit_log
      where entity_type = 'order_links' and entity_id = ${key} and created_at > now() - interval '1 hour'`);
    if (rows[0]!.total >= LINKS_PER_HOUR) return [];
    const found = await tx
      .select({ id: orders.id, token: orders.guestToken, createdAt: orders.createdAt })
      .from(orders)
      .where(and(sql`lower(${orders.customerEmail}) = ${email}`, ne(orders.status, "cart")))
      .orderBy(desc(orders.id))
      .limit(10);
    if (found.length > 0) await audit(tx, "order_links", key, "order_links_sent", null);
    return found;
  });
}
