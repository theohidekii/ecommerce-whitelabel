import { describe, expect, it } from "vitest";
import {
  buildLegalPage,
  consentCategories,
  ecommerceEvent,
  gaClientId,
  isPrivatePath,
  jobsForChange,
  needsConsentAnswer,
  parseConsent,
  parseStoreConfig,
  serializeConsent,
  validateStoreSettings,
} from "../src";

const rows = (settings: Record<string, unknown>) => Object.entries(settings).map(([key, value]) => ({ key, value }));

describe("configuração de medição", () => {
  it("fica desligada sem as chaves", () => {
    const store = parseStoreConfig([]);
    expect(store.analytics).toEqual({ ga4Id: null, metaPixelId: null });
    expect(consentCategories(store.analytics)).toEqual([]);
  });

  it("lê os identificadores da loja", () => {
    const store = parseStoreConfig(
      rows({ "analytics.ga4_id": "G-ABC123DEF4", "analytics.meta_pixel_id": "123456789012345" }),
    );
    expect(store.analytics).toEqual({ ga4Id: "G-ABC123DEF4", metaPixelId: "123456789012345" });
    expect(consentCategories(store.analytics)).toEqual(["analytics", "marketing"]);
  });

  it.each([
    ["analytics.ga4_id", "UA-1234-1"],
    ["analytics.ga4_id", "G-ABC');alert(1)//"],
    ["analytics.meta_pixel_id", "<script>"],
  ])("recusa %s = %j", (key, value) => {
    expect(() => validateStoreSettings({ [key]: value })).toThrow(key);
    expect(parseStoreConfig(rows({ [key]: value })).analytics).toEqual({ ga4Id: null, metaPixelId: null });
  });
});

describe("consentimento", () => {
  it("guarda e lê a resposta de cada categoria", () => {
    const value = serializeConsent({ analytics: true, marketing: false });
    expect(parseConsent(value)).toEqual({ analytics: true, marketing: false });
    expect(parseConsent(serializeConsent({ analytics: false }))).toEqual({ analytics: false });
  });

  it.each([undefined, "", "sim", "v0.a1", "v1.x1", "v1.a2"])("não aceita %j como resposta", (value) => {
    expect(parseConsent(value)).toEqual({});
  });

  it("pergunta de novo quando a loja passa a usar uma categoria nova", () => {
    expect(needsConsentAnswer({}, [])).toBe(false);
    expect(needsConsentAnswer({}, ["analytics"])).toBe(true);
    expect(needsConsentAnswer({ analytics: false }, ["analytics"])).toBe(false);
    expect(needsConsentAnswer({ analytics: true }, ["analytics", "marketing"])).toBe(true);
  });
});

describe("páginas que não podem ser medidas", () => {
  it.each(["/pedido/abc", "/pedido", "/admin", "/admin/pedidos/1", "/entrar", "/conta", "/conta/senha/abc"])("%s", (path) => {
    expect(isPrivatePath(path)).toBe(true);
  });

  it.each(["/", "/produtos", "/produto/pedido", "/carrinho", "/checkout", "/administracao"])("%s é pública", (path) => {
    expect(isPrivatePath(path)).toBe(false);
  });
});

describe("eventos de compra", () => {
  const lines = [
    { sku: "TRI-AZUL", name: "Tricoline", totalCents: 1245 },
    { sku: "LIN", name: "Linho", totalCents: 8990 },
  ];

  it("monta o mesmo evento para o Google e para o Meta", () => {
    expect(ecommerceEvent("add_to_cart", lines)).toEqual({
      ga: {
        name: "add_to_cart",
        params: {
          currency: "BRL",
          value: 102.35,
          items: [
            { item_id: "TRI-AZUL", item_name: "Tricoline", price: 12.45, quantity: 1 },
            { item_id: "LIN", item_name: "Linho", price: 89.9, quantity: 1 },
          ],
        },
      },
      meta: {
        name: "AddToCart",
        params: { currency: "BRL", value: 102.35, content_type: "product", content_ids: ["TRI-AZUL", "LIN"] },
      },
    });
    expect(ecommerceEvent("view_item", lines).meta.name).toBe("ViewContent");
    expect(ecommerceEvent("begin_checkout", lines).meta.name).toBe("InitiateCheckout");
  });

  it("lê o identificador do visitante no cookie do Google", () => {
    expect(gaClientId("GA1.1.1234567890.1700000000")).toBe("1234567890.1700000000");
    for (const value of [undefined, "", "GA1.1.abc.def", "qualquer"]) expect(gaClientId(value)).toBeNull();
  });

  it("registra a compra quando o pedido é pago, uma vez", () => {
    expect(jobsForChange("pending", "paid")).toEqual(["email", "purchase"]);
    expect(jobsForChange("paid", "shipped")).toEqual(["email"]);
  });
});

describe("política de privacidade", () => {
  const text = (settings: Record<string, unknown>) =>
    JSON.stringify(buildLegalPage("privacy", parseStoreConfig(rows(settings))));

  it("sem medição, diz que só há cookies necessários", () => {
    expect(text({})).toContain("apenas cookies necessários");
    expect(text({})).not.toContain("Google Analytics");
  });

  it("com medição, nomeia os serviços e como mudar a escolha", () => {
    const google = text({ "analytics.ga4_id": "G-ABC123DEF4" });
    expect(google).toContain("Google Analytics");
    expect(google).not.toContain("apenas cookies necessários");
    expect(google).not.toContain("Meta");
    expect(google).toContain("Preferências de cookies");
    expect(text({ "analytics.meta_pixel_id": "123456789012345" })).toContain("Meta");
  });
});
