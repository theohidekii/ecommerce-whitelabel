/**
 * Preço e total do pedido, sempre calculados no servidor. Tudo em centavos
 * inteiros; taxas em pontos-base (100 = 1%).
 */
import { formatMoney } from "./catalog";

export type PaymentMethod = "pix" | "card" | "boleto";

/** Mesma conta da coluna `order_items.total_cents`: meio centavo sobe. */
export function lineTotalCents(item: { unitPriceCents: number; quantity: number; unitScale: number }) {
  const scale = BigInt(item.unitScale);
  return Number((BigInt(item.unitPriceCents) * BigInt(item.quantity) + scale / 2n) / scale);
}

const share = (cents: number, basisPoints: number) => Math.round((cents * basisPoints) / 10_000);

export type PricedItem = {
  unitPriceCents: number;
  quantity: number;
  unitScale: number;
  /** Desconto PIX próprio do produto; nulo usa o da loja. */
  pixDiscountBps: number | null;
};

export type OrderTotals = {
  subtotalCents: number;
  couponDiscountCents: number;
  pixDiscountCents: number;
  cardSurchargeCents: number;
  shippingCents: number;
  totalCents: number;
};

/**
 * Ordem das contas: subtotal, cupom, depois a taxa da forma de pagamento sobre o
 * que sobrou dos produtos. O frete entra por último, sem desconto nem acréscimo.
 */
export function computeTotals(input: {
  items: readonly PricedItem[];
  pricing: { pixDiscountBps: number; cardSurchargeBps: number };
  paymentMethod?: PaymentMethod | undefined;
  couponDiscountCents?: number;
  shippingCents?: number;
}): OrderTotals {
  const lines = input.items.map((item) => ({ total: lineTotalCents(item), item }));
  const subtotalCents = lines.reduce((sum, line) => sum + line.total, 0);
  const couponDiscountCents = Math.min(input.couponDiscountCents ?? 0, subtotalCents);
  const afterCoupon = subtotalCents - couponDiscountCents;
  const shippingCents = input.shippingCents ?? 0;

  let pixDiscountCents = 0;
  if (input.paymentMethod === "pix" && subtotalCents > 0) {
    // Soma ponderada pela taxa de cada produto, reduzida na proporção do cupom.
    const weighted = lines.reduce(
      (sum, line) => sum + line.total * (line.item.pixDiscountBps ?? input.pricing.pixDiscountBps),
      0,
    );
    pixDiscountCents = Math.round((weighted * afterCoupon) / (subtotalCents * 10_000));
  }
  const cardSurchargeCents =
    input.paymentMethod === "card" ? share(afterCoupon, input.pricing.cardSurchargeBps) : 0;

  return {
    subtotalCents,
    couponDiscountCents,
    pixDiscountCents,
    cardSurchargeCents,
    shippingCents,
    totalCents: afterCoupon - pixDiscountCents + cardSurchargeCents + shippingCents,
  };
}

// ---------------------------------------------------------------- cupom

export type Coupon = {
  code: string;
  type: "percent" | "fixed";
  percentBps: number | null;
  amountCents: number | null;
  minOrderCents: number | null;
  usageLimit: number | null;
  usageCount: number;
  /** AAAA-MM-DD, último dia válido. */
  validUntil: string | null;
  restrictedUserId: number | null;
  active: boolean;
};

export function normalizeCouponCode(code: string): string | null {
  const normalized = code.trim().toUpperCase();
  return normalized.length >= 1 && normalized.length <= 50 ? normalized : null;
}

/** Data de hoje (AAAA-MM-DD) no fuso informado. */
export const todayIn = (timeZone: string, now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export type CouponRejection =
  | "not_found"
  | "inactive"
  | "expired"
  | "restricted"
  | "exhausted"
  | "already_used"
  | "below_minimum";

export const couponMessages: Record<Exclude<CouponRejection, "below_minimum">, string> = {
  not_found: "Cupom inválido.",
  inactive: "Este cupom está inativo.",
  expired: "Este cupom está expirado.",
  restricted: "Este cupom é exclusivo para o usuário vinculado.",
  exhausted: "Este cupom atingiu o limite de usos.",
  already_used: "Você já utilizou este cupom.",
};

export type CouponResult =
  | { ok: true; discountCents: number }
  | { ok: false; reason: CouponRejection; message: string };

export function evaluateCoupon(
  coupon: Coupon,
  context: { subtotalCents: number; userId: number | null; today: string; alreadyUsed: boolean },
): CouponResult {
  const reject = (reason: keyof typeof couponMessages): CouponResult => ({
    ok: false,
    reason,
    message: couponMessages[reason],
  });

  if (!coupon.active) return reject("inactive");
  if (coupon.validUntil !== null && coupon.validUntil < context.today) return reject("expired");
  if (coupon.restrictedUserId !== null && coupon.restrictedUserId !== context.userId) return reject("restricted");
  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) return reject("exhausted");
  if (context.alreadyUsed) return reject("already_used");
  if (coupon.minOrderCents !== null && context.subtotalCents < coupon.minOrderCents) {
    return {
      ok: false,
      reason: "below_minimum",
      message: `Este cupom exige pedido mínimo de ${formatMoney(coupon.minOrderCents)}.`,
    };
  }

  const discount =
    coupon.type === "percent"
      ? share(context.subtotalCents, coupon.percentBps ?? 0)
      : (coupon.amountCents ?? 0);
  return { ok: true, discountCents: Math.min(discount, context.subtotalCents) };
}
