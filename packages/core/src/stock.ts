/**
 * Estoque em qualquer unidade. As quantidades são inteiros em "unidades de
 * estoque"; `scale` diz quantas delas formam uma unidade de venda (ex.: "m" com
 * escala 100 = estoque em centímetros).
 */

export type Unit = { symbol: string; scale: number };

const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 6 });

export const formatQuantity = (quantity: number, { symbol, scale }: Unit) =>
  `${decimal.format(quantity / scale)} ${symbol}`;

/** Maior inteiro que a coluna do banco aceita. */
const MAX_QUANTITY = 2_147_483_647;

/** "30,5" na escala 100 vira 3050. Nulo se não for um número positivo exato nessa escala. */
export function parseQuantity(text: string, scale: number): number | null {
  if (!/^\d+([.,]\d+)?$/.test(text.trim())) return null;
  const exact = Number(text.trim().replace(",", ".")) * scale;
  const quantity = Math.round(exact);
  // A tolerância cobre o erro de ponto flutuante (0,29 × 100 = 28,999…).
  if (Math.abs(exact - quantity) > 1e-6 || quantity < 1 || quantity > MAX_QUANTITY) return null;
  return quantity;
}

export type QuantityRules = { minQuantity: number; quantityStep: number };
export type QuantityProblem = "invalid" | "below_minimum" | "off_step";

export function quantityProblem(quantity: number, rules: QuantityRules): QuantityProblem | null {
  if (!Number.isInteger(quantity) || quantity < 1) return "invalid";
  if (quantity < rules.minQuantity) return "below_minimum";
  return (quantity - rules.minQuantity) % rules.quantityStep === 0 ? null : "off_step";
}

/** Dá para comprar pelo menos a quantidade mínima? */
export function isAvailable(
  stock: { available: number; largestLot: number },
  product: { minQuantity: number; singleLot: boolean },
) {
  return (product.singleLot ? stock.largestLot : stock.available) >= product.minQuantity;
}

export type Lot = { id: number; available: number };
export type Allocation = { stockUnitId: number; quantity: number };

/**
 * Decide de quais lotes tirar a quantidade. `lots` vem em ordem de chegada.
 * Com `singleLot`, usa o menor lote que comporta tudo (sobra menos retalho);
 * sem ele, consome do mais antigo para o mais novo. Nulo = falta estoque.
 */
export function allocateQuantity(lots: readonly Lot[], quantity: number, singleLot: boolean): Allocation[] | null {
  if (singleLot) {
    let best: Lot | undefined;
    for (const lot of lots) {
      if (lot.available >= quantity && (!best || lot.available < best.available)) best = lot;
    }
    return best ? [{ stockUnitId: best.id, quantity }] : null;
  }

  const allocation: Allocation[] = [];
  let missing = quantity;
  for (const lot of lots) {
    const taken = Math.min(lot.available, missing);
    if (taken <= 0) continue;
    allocation.push({ stockUnitId: lot.id, quantity: taken });
    missing -= taken;
    if (missing === 0) return allocation;
  }
  return null;
}
