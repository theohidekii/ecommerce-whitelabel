/**
 * Ciclo do pedido: fechar o carrinho, cobrar, aplicar o que o gateway informa,
 * enviar e cancelar. Toda mudança trava a linha do pedido, então avisos
 * repetidos ou simultâneos não duplicam nada.
 */
import { randomUUID } from "node:crypto";
import {
  canTransition,
  computeTotals,
  gatewayPaymentStatus,
  type CheckoutData,
  type OrderStatus,
  type PaymentMethod,
  type PaymentState,
  type ShippingQuote,
} from "@skale/core";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { auditLog, couponRedemptions, coupons, orderItems, orders, payments, webhookEvents } from "../schema";
import { CartError, checkCoupon, isToken, lockCart, problemMessages, readCartItems, type Transaction } from "./cart";
import type { Db } from "./client";
import { cancelStockIn, confirmSaleIn, releaseStockIn, reserveStockIn, StockError } from "./stock";

export type OrderErrorCode = "not_found" | "invalid_status" | "method_mismatch" | "tracking_required";

export class OrderError extends Error {
  override name = "OrderError";
  constructor(
    readonly code: OrderErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type StatusChange = { orderId: number; from: OrderStatus; to: OrderStatus };

/** Chamado dentro da transação de cada mudança de status (ex.: para enfileirar avisos). */
export type OnStatusChange = (tx: Transaction, change: StatusChange) => Promise<void>;

export type OrderHooks = { onStatusChange?: OnStatusChange | undefined };

const audit = (tx: Transaction, orderId: number, action: string, data: unknown, actorUserId: number | null = null) =>
  tx.insert(auditLog).values({ action, entityType: "order", entityId: String(orderId), data, actorUserId });

type Order = typeof orders.$inferSelect;

async function lockOrderById(tx: Transaction, orderId: number) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
  return order ?? null;
}

async function move(
  tx: Transaction,
  order: Order,
  to: OrderStatus,
  hooks: OrderHooks,
  extra: Partial<typeof orders.$inferInsert> = {},
): Promise<StatusChange> {
  if (!canTransition(order.status, to)) {
    throw new OrderError("invalid_status", `O pedido não pode ir de "${order.status}" para "${to}"`);
  }
  await tx
    .update(orders)
    .set({ ...extra, status: to })
    .where(eq(orders.id, order.id));
  const change = { orderId: order.id, from: order.status, to };
  await hooks.onStatusChange?.(tx, change);
  return change;
}

// ---------------------------------------------------------------- fechamento

/**
 * Transforma o carrinho em pedido aguardando pagamento: recalcula tudo, confere
 * cupom e reserva o estoque. Tudo ou nada.
 */
export function placeOrder(
  db: Db,
  token: string | null,
  input: {
    data: CheckoutData;
    quote: ShippingQuote;
    pricing: { pixDiscountBps: number; cardSurchargeBps: number };
    reservationTtlMinutes: number;
  },
  hooks: OrderHooks = {},
) {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, token);
    if (!cart) throw new CartError("not_found", problemMessages.not_found);
    const items = await readCartItems(tx, cart.id);
    if (items.length === 0) throw new CartError("empty", problemMessages.empty);
    const broken = items.find((item) => item.problem);
    if (broken?.problem) throw new CartError(broken.problem, `${broken.name}: ${problemMessages[broken.problem]}`);

    const { customer, address, paymentMethod } = input.data;
    let couponDiscountCents = 0;
    if (cart.couponCode) {
      const { result } = await checkCoupon(tx, cart.couponCode, {
        subtotalCents: items.reduce((sum, item) => sum + item.totalCents, 0),
        userId: cart.userId,
        email: customer.email,
      });
      if (!result.ok) throw new CartError("coupon", result.message);
      couponDiscountCents = result.discountCents;
    }
    const totals = computeTotals({
      items,
      pricing: input.pricing,
      paymentMethod,
      couponDiscountCents,
      shippingCents: input.quote.cents,
    });
    if (totals.totalCents <= 0) throw new CartError("invalid_quantity", "O total do pedido precisa ser maior que zero.");

    for (const item of items) {
      await tx
        .update(orderItems)
        .set({ unitPriceCents: item.unitPriceCents, unitScale: item.unitScale, snapshot: item.snapshot })
        .where(eq(orderItems.id, item.id));
    }
    await move(tx, cart, "pending", hooks, {
      ...totals,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      customerCpf: customer.cpf,
      shippingAddress: address,
      shippingMethod: input.quote.name,
      shippingQuote: { ...input.quote, paymentMethod },
    });
    await reserveStockIn(tx, cart.id, input.reservationTtlMinutes);
    return { orderId: cart.id, totalCents: totals.totalCents };
  });
}

/** Forma de pagamento escolhida no fechamento (define o desconto ou acréscimo). */
const chosenMethod = (order: Order) => (order.shippingQuote as { paymentMethod?: PaymentMethod } | null)?.paymentMethod;

export async function getOrderById(db: Db, orderId: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) return null;
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.id));
  return { ...order, items };
}

export async function getOrderByToken(db: Db, token: string | null) {
  if (!isToken(token)) return null;
  const [order] = await db.select().from(orders).where(eq(orders.guestToken, token));
  if (!order) return null;
  const [items, paid] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id)),
    db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.id)),
  ]);
  return { ...order, paymentMethod: chosenMethod(order) ?? null, items, payments: paid };
}

export type OrderDetails = NonNullable<Awaited<ReturnType<typeof getOrderByToken>>>;

/**
 * Registra a intenção de cobrar. Enquanto o gateway não responder, repetir
 * devolve a mesma chave de idempotência, e o cliente não é cobrado duas vezes.
 */
export function startPayment(db: Db, token: string | null, method: PaymentMethod) {
  return db.transaction(async (tx) => {
    const [order] = isToken(token)
      ? await tx.select().from(orders).where(eq(orders.guestToken, token)).for("update")
      : [];
    if (!order) throw new OrderError("not_found", "Pedido não encontrado");
    if (order.status !== "pending") throw new OrderError("invalid_status", "Este pedido não aceita pagamento");
    if (chosenMethod(order) !== method) {
      throw new OrderError("method_mismatch", "A forma de pagamento mudou; refaça o fechamento do pedido");
    }

    const [open] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.orderId, order.id),
          eq(payments.method, method),
          eq(payments.status, "pending"),
          isNull(payments.providerPaymentId),
          eq(payments.amountCents, order.totalCents),
        ),
      );
    const payment =
      open ??
      (
        await tx
          .insert(payments)
          .values({ orderId: order.id, method, amountCents: order.totalCents, idempotencyKey: randomUUID() })
          .returning()
      )[0]!;
    return { ...payment, order };
  });
}

/** Cartão recusado na hora de criar (sem id no gateway): a próxima tentativa usa chave nova. */
export async function failPayment(db: Db, paymentId: number) {
  await db
    .update(payments)
    .set({ status: "failed" })
    .where(and(eq(payments.id, paymentId), eq(payments.status, "pending"), isNull(payments.providerPaymentId)));
}

export type GatewayUpdate = {
  id: string;
  status: string;
  statusDetail: string | null;
  amountCents: number;
  externalReference: string | null;
  method: PaymentMethod;
  installments: number;
  qrCode?: string | null;
  qrCodeBase64?: string | null;
  ticketUrl?: string | null;
};

/** Um pagamento só avança: um aviso atrasado não desfaz o que já aconteceu. */
function nextPaymentState(current: PaymentState | null, incoming: PaymentState): PaymentState {
  if (current === "refunded") return current;
  if (current === "paid") return incoming === "refunded" ? incoming : current;
  if (current === "failed" && incoming === "pending") return current;
  return incoming;
}

async function savePayment(tx: Transaction, order: Order, update: GatewayUpdate) {
  const mine = and(eq(payments.provider, "mercado_pago"), eq(payments.providerPaymentId, update.id));
  let [row] = await tx.select().from(payments).where(mine);
  if (!row) {
    // Adota a intenção de cobrança aberta; se não houver, cria o registro.
    [row] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.orderId, order.id),
          eq(payments.method, update.method),
          eq(payments.status, "pending"),
          isNull(payments.providerPaymentId),
          eq(payments.amountCents, update.amountCents),
        ),
      )
      .limit(1);
  }
  if (row && row.orderId !== order.id) return null;

  const status = nextPaymentState(row?.providerPaymentId ? row.status : null, gatewayPaymentStatus(update.status));
  const keepPrevious = row?.providerPaymentId && status === row.status;
  const values = {
    status,
    providerPaymentId: update.id,
    providerStatus: keepPrevious && status !== gatewayPaymentStatus(update.status) ? row!.providerStatus : update.status,
    providerStatusDetail: update.statusDetail,
    externalReference: update.externalReference,
    installments: update.installments,
    ...(update.qrCode
      ? { payload: { qrCode: update.qrCode, qrCodeBase64: update.qrCodeBase64, ticketUrl: update.ticketUrl } }
      : {}),
    ...(status === "paid" && !row?.paidAt ? { paidAt: new Date() } : {}),
  };
  if (row) await tx.update(payments).set(values).where(eq(payments.id, row.id));
  else if (update.amountCents > 0) {
    await tx.insert(payments).values({
      ...values,
      orderId: order.id,
      method: update.method,
      amountCents: update.amountCents,
      idempotencyKey: randomUUID(),
    });
  }
  return status;
}

async function recordCouponUse(tx: Transaction, order: Order) {
  if (!order.couponId) return;
  const created = await tx
    .insert(couponRedemptions)
    .values({ couponId: order.couponId, orderId: order.id, userId: order.userId })
    .onConflictDoNothing()
    .returning({ id: couponRedemptions.id });
  if (created.length > 0) {
    await tx
      .update(coupons)
      .set({ usageCount: sql`${coupons.usageCount} + 1` })
      .where(eq(coupons.id, order.couponId));
  }
}

/**
 * Aplica o estado de um pagamento CONSULTADO NA API do gateway (nunca o corpo do
 * aviso). Repetir é inofensivo.
 */
export function applyGatewayPayment(
  db: Db,
  update: GatewayUpdate,
  hooks: OrderHooks = {},
): Promise<{ orderId: number | null; change: StatusChange | null }> {
  const orderId = Number(update.externalReference);
  const nothing = { orderId: null, change: null };
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return Promise.resolve(nothing);

  return db.transaction(async (tx) => {
    const order = await lockOrderById(tx, orderId);
    if (!order) return nothing;
    const state = await savePayment(tx, order, update);
    if (state === null) return nothing;
    const done = (change: StatusChange | null) => ({ orderId, change });
    const detail = { paymentId: update.id, status: update.status, amountCents: update.amountCents };
    const awaiting = order.status === "pending" || order.status === "processing";

    if (state === "paid") {
      // Já pago por este mesmo pagamento: nada a fazer.
      if (["paid", "shipped", "delivered"].includes(order.status)) return done(null);
      if (!awaiting) {
        await audit(tx, orderId, "payment_needs_attention", { ...detail, orderStatus: order.status });
        return done(null);
      }
      if (update.amountCents !== order.totalCents) {
        await audit(tx, orderId, "payment_amount_mismatch", { ...detail, expectedCents: order.totalCents });
        return done(null);
      }
      try {
        // Transação aninhada: se faltar estoque, o pagamento continua registrado.
        await tx.transaction((nested) => confirmSaleIn(nested, orderId));
      } catch (error) {
        if (!(error instanceof StockError)) throw error;
        await audit(tx, orderId, "paid_without_stock", { ...detail, error: error.message });
      }
      await recordCouponUse(tx, order);
      return done(await move(tx, order, "paid", hooks, { paidAt: new Date() }));
    }

    if (state === "refunded") {
      if (order.status === "canceled") return done(null);
      await audit(tx, orderId, "payment_refunded", detail);
      if (!canTransition(order.status, "canceled")) return done(null);
      await cancelStockIn(tx, orderId, "Pagamento estornado");
      return done(await move(tx, order, "canceled", hooks, { canceledAt: new Date() }));
    }

    if (state === "pending" && update.status === "in_process" && order.status === "pending") {
      return done(await move(tx, order, "processing", hooks));
    }
    // Recusado: o pedido volta a aguardar pagamento e o cliente pode tentar de novo.
    if (state === "failed" && order.status === "processing") return done(await move(tx, order, "pending", hooks));
    return done(null);
  });
}

// ---------------------------------------------------------------- reabrir, enviar, cancelar

/**
 * O cliente quer mudar um pedido ainda não pago. Cancele antes os pagamentos
 * abertos no gateway.
 */
export function reopenOrder(db: Db, token: string | null, hooks: OrderHooks = {}) {
  return db.transaction(async (tx) => {
    const [order] = isToken(token)
      ? await tx.select().from(orders).where(eq(orders.guestToken, token)).for("update")
      : [];
    if (!order) throw new OrderError("not_found", "Pedido não encontrado");
    if (order.status !== "pending") {
      throw new OrderError("invalid_status", "Só um pedido aguardando pagamento pode ser alterado");
    }
    await releaseStockIn(tx, order.id);
    await tx.update(payments).set({ status: "failed" }).where(and(eq(payments.orderId, order.id), eq(payments.status, "pending")));
    return move(tx, order, "cart", hooks);
  });
}

export function cancelOrder(db: Db, orderId: number, reason: string, actorUserId: number | null, hooks: OrderHooks = {}) {
  return db.transaction(async (tx) => {
    const order = await lockOrderById(tx, orderId);
    if (!order) throw new OrderError("not_found", "Pedido não encontrado");
    if (!canTransition(order.status, "canceled")) {
      throw new OrderError("invalid_status", "Este pedido não pode mais ser cancelado");
    }
    await cancelStockIn(tx, orderId, reason);
    await audit(tx, orderId, "order_canceled", { reason, from: order.status }, actorUserId);
    return move(tx, order, "canceled", hooks, { canceledAt: new Date() });
  });
}

/** Marca como enviado (com rastreio, se houver) ou entregue. */
export function advanceOrder(
  db: Db,
  orderId: number,
  to: "shipped" | "delivered",
  input: { trackingCode?: string | null; actorUserId: number | null },
  hooks: OrderHooks = {},
) {
  return db.transaction(async (tx) => {
    const order = await lockOrderById(tx, orderId);
    if (!order) throw new OrderError("not_found", "Pedido não encontrado");
    const tracking = input.trackingCode?.trim() || order.trackingCode;
    const change = await move(tx, order, to, hooks, {
      trackingCode: tracking,
      ...(to === "shipped" ? { shippedAt: new Date() } : { deliveredAt: new Date() }),
    });
    await audit(tx, orderId, `order_${to}`, { trackingCode: tracking }, input.actorUserId);
    return change;
  });
}

// ---------------------------------------------------------------- webhooks

/** Grava o aviso. `shouldProcess` é falso se ele já foi processado antes. */
export async function recordWebhookEvent(
  db: Db,
  event: {
    provider: string;
    eventKey: string;
    topic: string | null;
    resourceId: string | null;
    requestId: string | null;
    payload: unknown;
  },
) {
  const [row] = await db
    .insert(webhookEvents)
    .values({ ...event, signatureValid: true })
    .onConflictDoUpdate({
      target: [webhookEvents.provider, webhookEvents.eventKey],
      set: { attempts: sql`${webhookEvents.attempts} + 1` },
    })
    .returning({ id: webhookEvents.id, status: webhookEvents.status });
  return { id: row!.id, shouldProcess: row!.status === "received" || row!.status === "failed" };
}

export async function updateWebhookEvent(
  db: Db,
  id: number,
  status: "processed" | "ignored" | "failed",
  error?: string,
) {
  await db
    .update(webhookEvents)
    .set({ status, error: error ?? null, processedAt: status === "failed" ? null : new Date() })
    .where(eq(webhookEvents.id, id));
}
