import { describe, expect, it } from "vitest";
import { allocateQuantity, formatQuantity, isAvailable, parseQuantity, quantityProblem } from "../src";

const unit = { symbol: "un", scale: 1 };
const meter = { symbol: "m", scale: 100 };
const kilo = { symbol: "kg", scale: 1000 };

describe("quantidade na unidade de venda", () => {
  it("mostra a quantidade guardada na unidade de venda", () => {
    expect(formatQuantity(12, unit)).toBe("12 un");
    expect(formatQuantity(50, meter)).toBe("0,5 m");
    expect(formatQuantity(1250, kilo)).toBe("1,25 kg");
    expect(formatQuantity(150000, meter)).toBe("1.500 m");
  });

  it("converte o que a pessoa digita para unidades de estoque", () => {
    expect(parseQuantity("3", 1)).toBe(3);
    expect(parseQuantity("30,5", 100)).toBe(3050);
    expect(parseQuantity("0.29", 100)).toBe(29);
    expect(parseQuantity("1,5", 12)).toBe(18);
  });

  it.each([
    ["1,5", 1],
    ["0,001", 100],
    ["0", 100],
    ["-2", 100],
    ["1.500,5", 100],
    ["abc", 1],
    ["", 1],
    ["99999999999", 100],
  ])("recusa %s na escala %s", (text, scale) => {
    expect(parseQuantity(text, scale)).toBeNull();
  });
});

describe("mínimo e passo", () => {
  const rules = { minQuantity: 50, quantityStep: 10 };

  it("aceita o mínimo e os passos a partir dele", () => {
    for (const quantity of [50, 60, 200]) expect(quantityProblem(quantity, rules)).toBeNull();
  });

  it("recusa abaixo do mínimo, fora do passo e valores que não são inteiros positivos", () => {
    expect(quantityProblem(40, rules)).toBe("below_minimum");
    expect(quantityProblem(55, rules)).toBe("off_step");
    expect(quantityProblem(50.5, rules)).toBe("invalid");
    expect(quantityProblem(0, rules)).toBe("invalid");
  });

  it("conta o passo a partir do mínimo, mesmo que ele não seja múltiplo", () => {
    const offset = { minQuantity: 25, quantityStep: 10 };
    expect(quantityProblem(35, offset)).toBeNull();
    expect(quantityProblem(30, offset)).toBe("off_step");
  });
});

describe("disponibilidade", () => {
  it("com lote único, o maior lote precisa atender o mínimo", () => {
    const product = { minQuantity: 50, singleLot: true };
    expect(isAvailable({ available: 80, largestLot: 40 }, product)).toBe(false);
    expect(isAvailable({ available: 80, largestLot: 50 }, product)).toBe(true);
  });

  it("sem lote único, vale a soma", () => {
    expect(isAvailable({ available: 80, largestLot: 40 }, { minQuantity: 50, singleLot: false })).toBe(true);
  });
});

describe("escolha dos lotes", () => {
  // Já em ordem de chegada (mais antigo primeiro).
  const lots = [
    { id: 1, available: 300 },
    { id: 2, available: 120 },
    { id: 3, available: 500 },
  ];

  it("com lote único, usa o menor lote que comporta, para sobrar menos retalho", () => {
    expect(allocateQuantity(lots, 100, true)).toEqual([{ stockUnitId: 2, quantity: 100 }]);
    expect(allocateQuantity(lots, 200, true)).toEqual([{ stockUnitId: 1, quantity: 200 }]);
  });

  it("com lote único, não junta lotes", () => {
    expect(allocateQuantity(lots, 600, true)).toBeNull();
  });

  it("em caso de empate, usa o lote mais antigo", () => {
    const equal = [
      { id: 7, available: 100 },
      { id: 4, available: 100 },
    ];
    expect(allocateQuantity(equal, 50, true)).toEqual([{ stockUnitId: 7, quantity: 50 }]);
  });

  it("sem lote único, consome do mais antigo para o mais novo", () => {
    expect(allocateQuantity(lots, 450, false)).toEqual([
      { stockUnitId: 1, quantity: 300 },
      { stockUnitId: 2, quantity: 120 },
      { stockUnitId: 3, quantity: 30 },
    ]);
  });

  it("devolve nulo quando falta estoque e ignora lote zerado", () => {
    expect(allocateQuantity(lots, 921, false)).toBeNull();
    expect(allocateQuantity([{ id: 9, available: 0 }, ...lots], 10, false)).toEqual([
      { stockUnitId: 1, quantity: 10 },
    ]);
  });
});
