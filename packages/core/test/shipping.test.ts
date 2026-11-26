import { describe, expect, it } from "vitest";
import {
  billableGrams,
  buildPackage,
  normalizeZipCode,
  parseStoreConfig,
  quoteShipping,
  tableQuotes,
  validateStoreSettings,
  type ShippingConfig,
} from "../src";

const line = (over: Partial<Parameters<typeof buildPackage>[0][number]> = {}) => ({
  quantity: 1,
  unitScale: 1,
  weightGramsPerUnit: 200,
  packageLengthCm: 30,
  packageWidthCm: 20,
  packageHeightMmPerUnit: 10,
  ...over,
});

const config: ShippingConfig = {
  originZip: "01001000",
  services: ["1", "2"],
  pickup: null,
  freeAboveCents: null,
  table: [
    {
      id: "economico",
      name: "Econômico",
      zipFrom: "01000000",
      zipTo: "19999999",
      days: "4 a 7 dias úteis",
      bands: [
        { maxGrams: 1000, cents: 1800 },
        { maxGrams: 500, cents: 1500 },
      ],
    },
    {
      id: "economico",
      name: "Econômico",
      zipFrom: "00000000",
      zipTo: "99999999",
      days: "8 a 12 dias úteis",
      bands: [{ maxGrams: 10_000, cents: 4000 }],
    },
  ],
};

describe("pacote a partir dos itens", () => {
  it("soma peso e altura pela quantidade na unidade de venda", () => {
    const parcel = buildPackage([
      line({ quantity: 250, unitScale: 100 }), // 2,5 unidades
      line({ quantity: 2, packageLengthCm: 40, packageWidthCm: 15 }),
    ]);
    expect(parcel).toEqual({ weightGrams: 900, lengthCm: 40, widthCm: 20, heightCm: 5 });
  });

  it("nunca tem peso ou altura zero", () => {
    const parcel = buildPackage([line({ quantity: 1, unitScale: 1000, weightGramsPerUnit: 1, packageHeightMmPerUnit: 1 })]);
    expect(parcel).toMatchObject({ weightGrams: 1, heightCm: 1 });
  });

  it("cobra o maior entre o peso real e o peso cubado (PesoDimensionalTest)", () => {
    expect(billableGrams({ weightGrams: 500, lengthCm: 30, widthCm: 20, heightCm: 5 })).toBe(500);
    expect(billableGrams({ weightGrams: 500, lengthCm: 60, widthCm: 40, heightCm: 20 })).toBe(8000);
  });
});

describe("CEP", () => {
  it("aceita com ou sem traço e recusa o resto", () => {
    expect(normalizeZipCode("01001-000")).toBe("01001000");
    expect(normalizeZipCode(" 01001000 ")).toBe("01001000");
    for (const bad of ["0100100", "010010000", "abcdefgh", ""]) expect(normalizeZipCode(bad)).toBeNull();
  });
});

describe("tabela fixa", () => {
  it("usa a primeira faixa de CEP de cada serviço e a menor faixa de peso que cabe", () => {
    expect(tableQuotes(config, "05000000", 400)).toEqual([
      { id: "table:economico", name: "Econômico", description: "4 a 7 dias úteis", cents: 1500 },
    ]);
    expect(tableQuotes(config, "05000000", 600)[0]?.cents).toBe(1800);
    expect(tableQuotes(config, "80000000", 600)[0]?.cents).toBe(4000);
  });

  it("passa para a faixa seguinte quando o peso estoura a primeira, e não cota peso sem faixa", () => {
    expect(tableQuotes(config, "05000000", 5000)[0]?.cents).toBe(4000);
    expect(tableQuotes(config, "05000000", 20_000)).toEqual([]);
  });
});

describe("cotação", () => {
  const input = {
    config,
    zipCode: "05000000",
    parcel: { weightGrams: 400, lengthCm: 20, widthCm: 15, heightCm: 5 },
    subtotalCents: 5000,
  };
  const api = [{ id: "carrier:1", name: "PAC", description: "5 dias úteis", cents: 2000 }];

  it("usa a transportadora quando ela responde", async () => {
    expect(await quoteShipping({ ...input, carrier: async () => api })).toEqual(api);
  });

  it.each([
    ["falha", async () => Promise.reject(new Error("fora do ar"))],
    ["não devolve nada", async () => []],
  ])("cai na tabela quando a transportadora %s", async (_label, carrier) => {
    const errors: unknown[] = [];
    const quotes = await quoteShipping({ ...input, carrier, onCarrierError: (e) => errors.push(e) });
    expect(quotes.map((q) => q.id)).toEqual(["table:economico"]);
  });

  it("acrescenta retirada e frete grátis quando configurados, do mais barato ao mais caro", async () => {
    const quotes = await quoteShipping({
      ...input,
      config: { ...config, pickup: { name: "Retirada", description: "Combinar" }, freeAboveCents: 5000 },
    });
    expect(quotes.map((q) => [q.id, q.cents])).toEqual([
      ["free", 0],
      ["pickup", 0],
      ["table:economico", 1500],
    ]);
  });

  it("não oferece frete grátis abaixo do valor", async () => {
    const quotes = await quoteShipping({ ...input, config: { ...config, freeAboveCents: 5001 } });
    expect(quotes.some((q) => q.id === "free")).toBe(false);
  });

  it("sem configuração nem transportadora, não inventa preço", async () => {
    const empty: ShippingConfig = { originZip: null, services: [], pickup: null, freeAboveCents: null, table: [] };
    expect(await quoteShipping({ ...input, config: empty })).toEqual([]);
  });
});

describe("configuração do frete", () => {
  it("tem padrão vazio e aceita configuração parcial", () => {
    expect(parseStoreConfig([]).shipping).toMatchObject({ table: [], pickup: null, originZip: null });
    const [row] = validateStoreSettings({ "shipping.config": { originZip: "01001-000" } });
    expect(row?.value).toMatchObject({ originZip: "01001000", services: ["1", "2"] });
  });

  it("recusa faixa de CEP invertida, preço negativo e campo desconhecido", () => {
    const rule = { id: "a", name: "A", zipFrom: "20000000", zipTo: "10000000", days: "x", bands: [{ maxGrams: 1, cents: 1 }] };
    expect(() => validateStoreSettings({ "shipping.config": { table: [rule] } })).toThrow("shipping.config");
    expect(() => validateStoreSettings({ "shipping.config": { freeAbove: 1 } })).toThrow("shipping.config");
    const negative = { ...rule, zipFrom: "00000000", bands: [{ maxGrams: 1, cents: -1 }] };
    expect(() => validateStoreSettings({ "shipping.config": { table: [negative] } })).toThrow("shipping.config");
  });
});
