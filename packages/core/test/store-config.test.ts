import { describe, expect, it } from "vitest";
import { createStoreConfigLoader, isDarkColor, parseStoreConfig, themeCssVariables, validateStoreSettings } from "../src";

const rows = (settings: Record<string, unknown>) =>
  Object.entries(settings).map(([key, value]) => ({ key, value }));

describe("parseStoreConfig", () => {
  it("usa padrões neutros em um banco sem configuração", () => {
    const config = parseStoreConfig([]);
    expect(config.name).toBe("Loja");
    expect(config.logoUrl).toBeNull();
    expect(config.contact).toEqual({ email: null, phone: null, whatsapp: null, address: null });
    expect(config.pricing).toEqual({ pixDiscountBps: 0, cardSurchargeBps: 0 });
    expect(config.stockUnit).toEqual({ symbol: "un", scale: 1, min: 1, step: 1, singleLot: false });
    expect(config.reservationTtlMinutes).toBe(30);
    expect(config.warnings).toEqual([]);
  });

  it("lê o que está no banco", () => {
    const config = parseStoreConfig(
      rows({
        "store.name": "Ateliê Teste",
        "store.logo_url": "https://cdn.example.test/logo.png",
        "contact.email": "oi@example.test",
        "theme.colors": { primary: "#112233" },
        "pricing.pix_discount_bps": 500,
        "pricing.card_surcharge_bps": 300,
        "stock.unit": { symbol: "m", scale: 100, min: 50 },
      }),
    );
    expect(config.name).toBe("Ateliê Teste");
    expect(config.logoUrl).toBe("https://cdn.example.test/logo.png");
    expect(config.contact.email).toBe("oi@example.test");
    expect(config.theme.primary).toBe("#112233");
    expect(config.theme.background).toBe(parseStoreConfig([]).theme.background);
    expect(config.pricing).toEqual({ pixDiscountBps: 500, cardSurchargeBps: 300 });
    expect(config.stockUnit).toEqual({ symbol: "m", scale: 100, min: 50, step: 1, singleLot: false });
  });

  it("usa o .env quando o banco não define nome e domínio", () => {
    const env = { STORE_NAME: "Do Env", STORE_DOMAIN: "loja.example.test" };
    expect(parseStoreConfig([], env)).toMatchObject({ name: "Do Env", domain: "loja.example.test" });
    expect(parseStoreConfig(rows({ "store.name": "Do Banco" }), env).name).toBe("Do Banco");
    expect(parseStoreConfig([], { STORE_NAME: "" }).name).toBe("Loja");
  });

  it("ignora valor visual inválido e avisa, sem derrubar a loja", () => {
    const config = parseStoreConfig(
      rows({ "theme.colors": { primary: "red;}body{display:none" }, "store.logo_url": "javascript:alert(1)" }),
    );
    expect(config.theme).toEqual(parseStoreConfig([]).theme);
    expect(config.logoUrl).toBeNull();
    expect(config.warnings).toHaveLength(2);
  });

  it.each(["//evil.example.test/x.png", "/\\evil.example.test/x.png", "http://cdn.example.test/x.png"])(
    "recusa o endereço de logo %s",
    (url) => {
      expect(parseStoreConfig(rows({ "store.logo_url": url })).logoUrl).toBeNull();
    },
  );

  it.each([
    ["pricing.pix_discount_bps", "5%"],
    ["pricing.pix_discount_bps", 10001],
    ["pricing.card_surcharge_bps", -1],
    ["stock.unit", { symbol: "m" }],
    ["stock.unit", { symbol: "m", scale: 0 }],
    ["stock.unit", { symbol: "m", scale: 100, minimum: 50 }],
    ["checkout.reservation_ttl_minutes", 0],
  ])("falha em regra de negócio inválida: %s = %s", (key, value) => {
    expect(() => parseStoreConfig(rows({ [key]: value }))).toThrow(key);
  });
});

describe("validateStoreSettings", () => {
  it("aceita chaves conhecidas válidas", () => {
    expect(validateStoreSettings({ "store.name": "X", "checkout.reservation_ttl_minutes": 50 })).toEqual([
      { key: "store.name", value: "X" },
      { key: "checkout.reservation_ttl_minutes", value: 50 },
    ]);
  });

  it("recusa chave desconhecida, para pegar erro de digitação", () => {
    expect(() => validateStoreSettings({ "pricing.pix_discount": 500 })).toThrow("pricing.pix_discount");
  });

  it("recusa qualquer valor inválido, inclusive visual", () => {
    expect(() => validateStoreSettings({ "theme.colors": { primary: "azul" } })).toThrow("theme.colors");
    expect(() => validateStoreSettings({ "theme.colors": { primry: "#000000" } })).toThrow("theme.colors");
  });
});

describe("themeCssVariables", () => {
  it("gera uma variável CSS por token", () => {
    const { theme } = parseStoreConfig(rows({ "theme.colors": { primary: "#112233" } }));
    expect(themeCssVariables(theme)).toMatchObject({
      "--store-primary": "#112233",
      "--store-primary-foreground": theme.primaryForeground,
    });
    expect(Object.keys(themeCssVariables(theme))).toHaveLength(Object.keys(theme).length);
  });
});

describe("createStoreConfigLoader", () => {
  it("só volta ao banco depois que o cache vence", async () => {
    let reads = 0;
    let time = 0;
    const load = createStoreConfigLoader({
      fetchSettings: async () => rows({ "store.name": `v${++reads}` }),
      ttlMs: 1000,
      now: () => time,
    });
    expect((await load()).name).toBe("v1");
    time = 999;
    expect((await load()).name).toBe("v1");
    time = 1000;
    expect((await load()).name).toBe("v2");
  });

  it("faz uma única leitura para pedidos simultâneos", async () => {
    let reads = 0;
    const load = createStoreConfigLoader({
      fetchSettings: async () => (reads++, []),
      ttlMs: 1000,
    });
    await Promise.all([load(), load(), load()]);
    expect(reads).toBe(1);
  });

  it("não guarda falha no cache", async () => {
    let reads = 0;
    const load = createStoreConfigLoader({
      fetchSettings: async () => {
        if (++reads === 1) throw new Error("banco fora");
        return [];
      },
      ttlMs: 1000,
    });
    await expect(load()).rejects.toThrow("banco fora");
    await expect(load()).resolves.toMatchObject({ name: "Loja" });
  });
});

describe("cor escura", () => {
  it.each(["#000000", "#111827", "#1f2937", "#00f", "#333"])("%s é escura", (color) => {
    expect(isDarkColor(color)).toBe(true);
  });

  it.each(["#ffffff", "#f3f4f6", "#fff", "#ffcc00", "#a3e635"])("%s é clara", (color) => {
    expect(isDarkColor(color)).toBe(false);
  });
});

describe("prazo de pedido sem pagamento", () => {
  const read = (value?: unknown) =>
    parseStoreConfig(value === undefined ? [] : rows({ "checkout.cancel_unpaid_after_hours": value })).cancelUnpaidAfterHours;

  it("é de 24 horas por padrão e zero desliga", () => {
    expect(read()).toBe(24);
    expect(read(0)).toBe(0);
    expect(read(72)).toBe(72);
  });

  it.each([-1, 1.5, "24", 10_000])("recusa %j", (value) => {
    expect(() => read(value)).toThrow("checkout.cancel_unpaid_after_hours");
  });
});
