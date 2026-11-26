/**
 * Carrinho de visitante, identificado por um token secreto. O navegador envia só
 * variante e quantidade; preço, desconto e total saem sempre daqui.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  computeTotals,
  couponMessages,
  evaluateCoupon,
  inheritText,
  isAvailable,
  lineTotalCents,
  normalizeCouponCode,
  quantityProblem,
  todayIn,
  variantPriceCents,
} from "@skale/core";
import { and, asc, eq, sql } from "drizzle-orm";
import { integer, pgView } from "drizzle-orm/pg-core";
import {
  categories,
  couponRedemptions,
  coupons,
  orderItems,
  orders,
  productImages,
  products,
  productVariants,
} from "../schema";
import type { Db } from "./client";

const variantAvailability = pgView("variant_availability", {
  variantId: integer("variant_id").notNull(),
  available: integer().notNull(),
  largestLot: integer("largest_lot").notNull(),
}).existing();

/** Fuso usado para validade de cupom. */
export const STORE_TIME_ZONE = "America/Sao_Paulo";

export type CartErrorCode =
  | "not_found"
  | "unavailable"
  | "invalid_quantity"
  | "below_minimum"
  | "off_step"
  | "insufficient"
  | "coupon"
  | "coupon_used"
  | "empty"
  | "changed"
  | "hold_limit";

export class CartError extends Error {
  override name = "CartError";
  constructor(
    readonly code: CartErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Executor = Db | Transaction;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isToken = (token: string | null | undefined): token is string => !!token && UUID.test(token);

/** Carrinho em aberto deste token, travado até o fim da transação. */
export async function lockCart(tx: Transaction, token: string | null) {
  if (!isToken(token)) return null;
  const [cart] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.guestToken, token), eq(orders.status, "cart")))
    .for("update");
  return cart ?? null;
}

async function findVariant(db: Executor, variantId: number) {
  const [found] = await db
    .select({
      variant: productVariants,
      product: products,
      categoryActive: categories.active,
      available: variantAvailability.available,
      largestLot: variantAvailability.largestLot,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(variantAvailability, eq(variantAvailability.variantId, productVariants.id))
    .where(eq(productVariants.id, variantId));
  if (!found) return null;
  return { ...found, sellable: found.variant.active && found.product.active && found.categoryActive };
}

type Found = NonNullable<Awaited<ReturnType<typeof findVariant>>>;

/** O que impede comprar essa quantidade agora, ou nulo. */
function purchaseProblem({ product, sellable, available, largestLot }: Found, quantity: number): CartErrorCode | null {
  if (!sellable) return "unavailable";
  const rule = quantityProblem(quantity, product);
  if (rule) return rule === "invalid" ? "invalid_quantity" : rule;
  // Disponível para a quantidade pedida, não só para o mínimo.
  return isAvailable({ available, largestLot }, { minQuantity: quantity, singleLot: product.singleLot })
    ? null
    : "insufficient";
}

export const problemMessages: Record<CartErrorCode, string> = {
  not_found: "Item não encontrado no carrinho.",
  unavailable: "Este produto não está mais à venda.",
  invalid_quantity: "Quantidade inválida.",
  below_minimum: "A quantidade está abaixo do mínimo.",
  off_step: "A quantidade não segue o passo permitido para este produto.",
  insufficient: "Não há estoque para essa quantidade.",
  coupon: "Cupom inválido.",
  coupon_used: couponMessages.already_used,
  empty: "O carrinho está vazio.",
  changed: "Seu carrinho mudou durante o fechamento. Calcule o frete de novo.",
  hold_limit: "Você já tem pedidos aguardando pagamento. Pague ou aguarde expirarem antes de fazer outro.",
};

const fail = (code: CartErrorCode): never => {
  throw new CartError(code, problemMessages[code]);
};

const itemValues = ({ variant, product }: Found) => ({
  unitPriceCents: variantPriceCents(variant, product),
  unitScale: product.unitScale,
  snapshot: {
    productName: product.name,
    sku: variant.sku,
    options: variant.optionValues,
    unitSymbol: product.unitSymbol,
  },
});

/** Soma `quantity` ao item. Devolve o token do carrinho (novo, se preciso). */
export async function addToCart(db: Db, token: string | null, variantId: number, quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1) fail("invalid_quantity");
  return db.transaction(async (tx) => {
    let cart = await lockCart(tx, token);
    const found = (await findVariant(tx, variantId)) ?? fail("unavailable");

    const [existing] = cart
      ? await tx
          .select()
          .from(orderItems)
          .where(and(eq(orderItems.orderId, cart.id), eq(orderItems.variantId, variantId)))
      : [];
    const total = (existing?.quantity ?? 0) + quantity;
    const problem = purchaseProblem(found, total);
    if (problem) fail(problem);

    // Token sempre gerado aqui: um valor escolhido pelo navegador nunca é adotado.
    cart ??= (await tx.insert(orders).values({ guestToken: randomUUID() }).returning())[0]!;
    const values = { ...itemValues(found), quantity: total };
    if (existing) await tx.update(orderItems).set(values).where(eq(orderItems.id, existing.id));
    else {
      await tx.insert(orderItems).values({ ...values, orderId: cart.id, productId: found.product.id, variantId });
    }
    return { token: cart.guestToken!, quantity: total };
  });
}

async function lockItem(tx: Transaction, token: string | null, itemId: number) {
  const cart = (await lockCart(tx, token)) ?? fail("not_found");
  const [item] = await tx
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, cart.id)));
  return item ?? fail("not_found");
}

export function setCartQuantity(db: Db, token: string | null, itemId: number, quantity: number) {
  return db.transaction(async (tx) => {
    const item = await lockItem(tx, token, itemId);
    const found = (await findVariant(tx, item.variantId)) ?? fail("unavailable");
    const problem = purchaseProblem(found, quantity);
    if (problem) fail(problem);
    await tx
      .update(orderItems)
      .set({ ...itemValues(found), quantity })
      .where(eq(orderItems.id, item.id));
  });
}

export function removeCartItem(db: Db, token: string | null, itemId: number) {
  return db.transaction(async (tx) => {
    const item = await lockItem(tx, token, itemId);
    await tx.delete(orderItems).where(eq(orderItems.id, item.id));
  });
}

/** Itens com preço e disponibilidade de agora. Não grava nada. */
export async function readCartItems(db: Executor, orderId: number) {
  const rows = await db
    .select({
      item: orderItems,
      slug: products.slug,
      coverKey: productImages.storageKey,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .leftJoin(productImages, and(eq(productImages.productId, products.id), eq(productImages.isCover, true)))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));

  const items = [];
  for (const { item, slug, coverKey } of rows) {
    const found = (await findVariant(db, item.variantId))!;
    const current = itemValues(found);
    items.push({
      id: item.id,
      variantId: item.variantId,
      productId: item.productId,
      slug,
      coverKey,
      name: current.snapshot.productName,
      sku: current.snapshot.sku,
      options: current.snapshot.options,
      description: inheritText(found.variant.description, found.product.shortDescription),
      quantity: item.quantity,
      unitSymbol: found.product.unitSymbol,
      unitScale: item.unitScale,
      minQuantity: found.product.minQuantity,
      quantityStep: found.product.quantityStep,
      unitPriceCents: current.unitPriceCents,
      pixDiscountBps: found.product.pixDiscountBps,
      totalCents: lineTotalCents({ ...current, quantity: item.quantity, unitScale: item.unitScale }),
      weightGramsPerUnit: found.product.weightGramsPerUnit,
      packageLengthCm: found.product.packageLengthCm,
      packageWidthCm: found.product.packageWidthCm,
      packageHeightMmPerUnit: found.product.packageHeightMmPerUnit,
      snapshot: current.snapshot,
      problem: purchaseProblem(found, item.quantity),
    });
  }
  return items;
}

export type CartItem = Awaited<ReturnType<typeof readCartItems>>[number];

/**
 * Resumo do que o frete e o desconto consideram. O fechamento compara com o
 * carrinho travado: se mudou depois da cotação, o frete cotado não vale mais.
 */
export function checkoutBasis(
  items: Pick<
    CartItem,
    | "variantId"
    | "quantity"
    | "totalCents"
    | "weightGramsPerUnit"
    | "packageLengthCm"
    | "packageWidthCm"
    | "packageHeightMmPerUnit"
  >[],
  couponDiscountCents: number,
) {
  const lines = items
    .map((item) => [
      item.variantId,
      item.quantity,
      item.totalCents,
      item.weightGramsPerUnit,
      item.packageLengthCm,
      item.packageWidthCm,
      item.packageHeightMmPerUnit,
    ])
    .sort((a, b) => Number(a[0]) - Number(b[0]));
  return createHash("sha256").update(JSON.stringify([lines, couponDiscountCents])).digest("hex");
}

/** Cupom pelo código. `lock` serializa quem disputa os usos até o fim da transação. */
async function findCoupon(db: Executor, code: string, lock: boolean) {
  const query = db.select().from(coupons).where(eq(coupons.code, code));
  // "no key update" não atrapalha quem só grava um carrinho apontando para o cupom.
  const [coupon] = await (lock ? query.for("no key update") : query);
  return coupon ?? null;
}

/**
 * Pedidos abertos que ocupam um uso do cupom: em análise, com estoque ainda
 * reservado ou com uma cobrança criada há pouco.
 */
async function couponHolds(
  db: Executor,
  couponId: number,
  who: { userId: number | null; email: string | null },
  hold: { exceptOrderId: number; chargeMinutes: number },
) {
  const byUser = who.userId === null ? sql`false` : sql`o.user_id = ${who.userId}`;
  const byEmail = who.email ? sql`lower(o.customer_email) = lower(${who.email})` : sql`false`;
  const { rows } = await db.execute<{ total: number; mine: number }>(sql`
    select count(*)::int as total,
      (count(*) filter (where ${byUser} or ${byEmail}))::int as mine
    from orders o
    where o.coupon_id = ${couponId}
      and o.id <> ${hold.exceptOrderId}
      and (
        o.status = 'processing'
        or (o.status = 'pending' and (
          exists (select 1 from reservations r join order_items i on i.id = r.order_item_id
            where i.order_id = o.id and r.status = 'active' and r.expires_at > clock_timestamp())
          or exists (select 1 from payments p where p.order_id = o.id and p.status = 'pending'
            and p.created_at > clock_timestamp() - make_interval(mins => ${hold.chargeMinutes}::integer))
        ))
      )`);
  return rows[0]!;
}

/** Um uso por cliente: pela conta ou pelo e-mail de um pedido já pago. */
async function alreadyUsed(db: Executor, couponId: number, userId: number | null, email: string | null) {
  if (userId === null && !email) return false;
  const byUser = userId === null ? sql`false` : sql`${couponRedemptions.userId} = ${userId}`;
  const byEmail = email ? sql`lower(${orders.customerEmail}) = lower(${email})` : sql`false`;
  const [found] = await db
    .select({ id: couponRedemptions.id })
    .from(couponRedemptions)
    .innerJoin(orders, eq(orders.id, couponRedemptions.orderId))
    .where(and(eq(couponRedemptions.couponId, couponId), sql`(${byUser} or ${byEmail})`))
    .limit(1);
  return !!found;
}

/**
 * Avalia o cupom. Com `hold` (no fechamento e na cobrança), o cupom fica travado
 * e os pedidos abertos de outros também contam como usos.
 */
export async function checkCoupon(
  db: Executor,
  code: string,
  context: { subtotalCents: number; userId: number | null; email: string | null },
  hold?: { exceptOrderId: number; chargeMinutes: number },
) {
  const coupon = await findCoupon(db, code, !!hold);
  if (!coupon) {
    const missing = { ok: false as const, reason: "not_found" as const, message: couponMessages.not_found };
    return { coupon: null, result: missing };
  }
  const open = hold ? await couponHolds(db, coupon.id, context, hold) : { total: 0, mine: 0 };
  const result = evaluateCoupon(
    // Quem já segura um uso ouve "já utilizado", mesmo que ele também tenha esgotado o limite.
    { ...coupon, usageCount: open.mine > 0 ? 0 : coupon.usageCount + open.total },
    {
      subtotalCents: context.subtotalCents,
      userId: context.userId,
      today: todayIn(STORE_TIME_ZONE),
      alreadyUsed: open.mine > 0 || (await alreadyUsed(db, coupon.id, context.userId, context.email)),
    },
  );
  return { coupon, result };
}

export function applyCoupon(db: Db, token: string | null, input: string) {
  return db.transaction(async (tx) => {
    const cart = (await lockCart(tx, token)) ?? fail("not_found");
    const items = await readCartItems(tx, cart.id);
    if (items.length === 0) fail("empty");

    const code = normalizeCouponCode(input);
    if (!code) throw new CartError("coupon", couponMessages.not_found);
    const { coupon, result } = await checkCoupon(tx, code, {
      subtotalCents: items.reduce((sum, item) => sum + item.totalCents, 0),
      userId: cart.userId,
      email: cart.customerEmail,
    });
    if (!coupon || !result.ok) throw new CartError("coupon", result.ok ? couponMessages.not_found : result.message);
    await tx.update(orders).set({ couponId: coupon.id, couponCode: coupon.code }).where(eq(orders.id, cart.id));
  });
}

export function removeCoupon(db: Db, token: string | null) {
  return db.transaction(async (tx) => {
    const cart = (await lockCart(tx, token)) ?? fail("not_found");
    await tx.update(orders).set({ couponId: null, couponCode: null }).where(eq(orders.id, cart.id));
  });
}

/**
 * Carrinho como a loja deve mostrar. O cupom é reavaliado a cada leitura. Sem
 * forma de pagamento, nenhuma taxa de PIX ou cartão entra no total.
 */
export async function getCart(
  db: Db,
  token: string | null,
  store: { pricing: { pixDiscountBps: number; cardSurchargeBps: number } },
) {
  if (!isToken(token)) return null;
  const [cart] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.guestToken, token), eq(orders.status, "cart")));
  if (!cart) return null;

  const items = await readCartItems(db, cart.id);
  const subtotalCents = items.reduce((sum, item) => sum + item.totalCents, 0);

  let coupon: { code: string; discountCents: number; message: string | null } | null = null;
  if (cart.couponCode) {
    const { result } = await checkCoupon(db, cart.couponCode, {
      subtotalCents,
      userId: cart.userId,
      email: cart.customerEmail,
    });
    coupon = result.ok
      ? { code: cart.couponCode, discountCents: result.discountCents, message: null }
      : { code: cart.couponCode, discountCents: 0, message: result.message };
  }

  const totalsFor = (paymentMethod?: "pix" | "card") =>
    computeTotals({
      items,
      pricing: store.pricing,
      paymentMethod,
      couponDiscountCents: coupon?.discountCents ?? 0,
    });

  return {
    id: cart.id,
    items,
    coupon,
    totals: totalsFor(),
    pixTotalCents: totalsFor("pix").totalCents,
    cardTotalCents: totalsFor("card").totalCents,
  };
}

export type CartView = NonNullable<Awaited<ReturnType<typeof getCart>>>;

/** Quantidade de itens, para o cabeçalho. */
export async function countCartItems(db: Db, token: string | null) {
  if (!isToken(token)) return 0;
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.guestToken, token), eq(orders.status, "cart")));
  return row?.total ?? 0;
}
