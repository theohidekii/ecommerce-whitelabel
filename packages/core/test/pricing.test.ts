import { describe, expect, it } from "vitest";
import { computeTotals, evaluateCoupon, lineTotalCents, normalizeCouponCode, todayIn, type Coupon } from "../src";

const noFees = { pixDiscountBps: 0, cardSurchargeBps: 0 };
const item = (unitPriceCents: number, quantity: number, unitScale = 1, pixDiscountBps: number | null = null) => ({
  unitPriceCents,
  quantity,
  unitScale,
  pixDiscountBps,
});

describe("total da linha", () => {
  it("arredonda meio centavo para cima, como o banco", () => {
    expect(lineTotalCents(item(2490, 125, 100))).toBe(3113);
    expect(lineTotalCents(item(1000, 3))).toBe(3000);
    expect(lineTotalCents(item(999, 1, 1000))).toBe(1);
  });

  it("não perde precisão com valores grandes", () => {
    expect(lineTotalCents(item(2_000_000_000, 100_000_000, 100_000_000))).toBe(2_000_000_000);
  });
});

describe("totais do pedido", () => {
  const items = [item(1000, 2), item(2490, 100, 100)]; // 20,00 + 24,90

  it("sem taxas, é subtotal mais frete", () => {
    expect(computeTotals({ items, pricing: noFees, paymentMethod: "pix", shippingCents: 1500 })).toEqual({
      subtotalCents: 4490,
      couponDiscountCents: 0,
      pixDiscountCents: 0,
      cardSurchargeCents: 0,
      shippingCents: 1500,
      totalCents: 5990,
    });
  });

  it("aplica o desconto PIX depois do cupom e não sobre o frete", () => {
    const totals = computeTotals({
      items,
      pricing: { pixDiscountBps: 1000, cardSurchargeBps: 500 },
      paymentMethod: "pix",
      couponDiscountCents: 490,
      shippingCents: 1000,
    });
    expect(totals).toMatchObject({ pixDiscountCents: 400, cardSurchargeCents: 0, totalCents: 4600 });
  });

  it("aplica o acréscimo no cartão depois do cupom e não sobre o frete", () => {
    const totals = computeTotals({
      items,
      pricing: { pixDiscountBps: 1000, cardSurchargeBps: 500 },
      paymentMethod: "card",
      couponDiscountCents: 490,
      shippingCents: 1000,
    });
    expect(totals).toMatchObject({ pixDiscountCents: 0, cardSurchargeCents: 200, totalCents: 5200 });
  });

  it("usa o desconto PIX do produto no lugar do da loja", () => {
    const totals = computeTotals({
      items: [item(1000, 1, 1, 2000), item(1000, 1, 1, 0), item(1000, 1)],
      pricing: { pixDiscountBps: 1000, cardSurchargeBps: 0 },
      paymentMethod: "pix",
    });
    expect(totals.pixDiscountCents).toBe(300);
  });

  it("sem forma de pagamento, não aplica nenhuma taxa", () => {
    const totals = computeTotals({ items, pricing: { pixDiscountBps: 1000, cardSurchargeBps: 500 } });
    expect(totals).toMatchObject({ pixDiscountCents: 0, cardSurchargeCents: 0, totalCents: 4490 });
  });

  it("o cupom nunca passa do subtotal, e o frete continua cobrado", () => {
    const totals = computeTotals({
      items,
      pricing: { pixDiscountBps: 1000, cardSurchargeBps: 0 },
      paymentMethod: "pix",
      couponDiscountCents: 999_999,
      shippingCents: 700,
    });
    expect(totals).toMatchObject({ couponDiscountCents: 4490, pixDiscountCents: 0, totalCents: 700 });
  });
});

describe("cupom (CupomCheckoutTest)", () => {
  const coupon: Coupon = {
    code: "DEZ",
    type: "percent",
    percentBps: 1000,
    amountCents: null,
    minOrderCents: null,
    usageLimit: null,
    usageCount: 0,
    validUntil: null,
    restrictedUserId: null,
    active: true,
  };
  const context = { subtotalCents: 10_000, userId: null as number | null, today: "2026-03-10", alreadyUsed: false };
  const evaluate = (over: Partial<Coupon> = {}, ctx: Partial<typeof context> = {}) =>
    evaluateCoupon({ ...coupon, ...over }, { ...context, ...ctx });

  it("calcula desconto percentual e fixo", () => {
    expect(evaluate()).toEqual({ ok: true, discountCents: 1000 });
    expect(evaluate({ type: "fixed", percentBps: null, amountCents: 2000 })).toEqual({ ok: true, discountCents: 2000 });
  });

  it("o desconto fixo não passa do subtotal", () => {
    expect(evaluate({ type: "fixed", percentBps: null, amountCents: 20_000 })).toEqual({
      ok: true,
      discountCents: 10_000,
    });
  });

  it.each([
    ["inativo", { active: false }, {}, "inactive"],
    ["expirado", { validUntil: "2026-03-09" }, {}, "expired"],
    ["esgotado", { usageLimit: 5, usageCount: 5 }, {}, "exhausted"],
    ["já usado pelo cliente", {}, { alreadyUsed: true }, "already_used"],
    ["abaixo do mínimo", { minOrderCents: 10_001 }, {}, "below_minimum"],
    ["restrito a outra pessoa", { restrictedUserId: 7 }, { userId: 8 }, "restricted"],
    ["restrito, sem login", { restrictedUserId: 7 }, {}, "restricted"],
  ] as [string, Partial<Coupon>, Partial<typeof context>, string][])("recusa cupom %s", (_label, over, ctx, reason) => {
    expect(evaluate(over, ctx)).toMatchObject({ ok: false, reason });
  });

  it("vale no último dia e para o usuário autorizado", () => {
    expect(evaluate({ validUntil: "2026-03-10" }).ok).toBe(true);
    expect(evaluate({ restrictedUserId: 7 }, { userId: 7 }).ok).toBe(true);
  });

  it("diz o pedido mínimo na mensagem", () => {
    const result = evaluate({ minOrderCents: 50_000 });
    expect(!result.ok && result.message.replace(/\s/g, " ")).toContain("R$ 500,00");
  });

  it("normaliza o código", () => {
    expect(normalizeCouponCode("  bemvindo10 ")).toBe("BEMVINDO10");
    expect(normalizeCouponCode("   ")).toBeNull();
    expect(normalizeCouponCode("x".repeat(51))).toBeNull();
  });

  it("usa o dia do fuso da loja", () => {
    expect(todayIn("America/Sao_Paulo", new Date("2026-03-11T01:30:00Z"))).toBe("2026-03-10");
  });
});
