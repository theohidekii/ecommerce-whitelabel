import { describe, expect, it } from "vitest";
import {
  installmentOffer,
  parseStoreConfig,
  productJsonLd,
  safeJsonLd,
  searchTerms,
  validateStoreSettings,
  whatsappLink,
} from "../src";

const rows = (settings: Record<string, unknown>) => Object.entries(settings).map(([key, value]) => ({ key, value }));

describe("dados do produto para buscadores", () => {
  const input = {
    name: "Linho </script> Puro",
    description: "Leve",
    sku: "LIN",
    brand: null,
    url: "https://loja.example/produto/linho",
    images: ["https://cdn.example/a.jpg"],
    priceCents: 8990,
    inStock: true,
  };

  it("descreve oferta, preço e disponibilidade", () => {
    expect(productJsonLd(input)).toMatchObject({
      "@type": "Product",
      sku: "LIN",
      offers: { "@type": "Offer", priceCurrency: "BRL", price: "89.90", availability: "https://schema.org/InStock" },
    });
    expect(productJsonLd({ ...input, inStock: false }).offers.availability).toBe("https://schema.org/OutOfStock");
    expect(productJsonLd(input)).not.toHaveProperty("brand");
  });

  it("não deixa um texto do catálogo fechar o script", () => {
    const text = safeJsonLd(productJsonLd(input));
    expect(text).not.toContain("</script>");
    expect(JSON.parse(text).name).toBe(input.name);
  });
});

describe("link do WhatsApp", () => {
  it.each([
    ["(11) 98888-7777", "https://wa.me/5511988887777"],
    ["+55 11 98888-7777", "https://wa.me/5511988887777"],
    ["1133334444", "https://wa.me/551133334444"],
  ])("%s", (number, link) => {
    expect(whatsappLink(number)).toBe(link);
  });

  it.each([null, "", "chame no zap", "123"])("sem número válido, não há link: %j", (number) => {
    expect(whatsappLink(number)).toBeNull();
  });
});

describe("parcelamento exibido", () => {
  const rule = { interestFree: 6, minInstallmentCents: 500 };

  it("divide sem juros, respeitando a parcela mínima", () => {
    expect(installmentOffer(12000, rule)).toEqual({ count: 6, cents: 2000 });
    expect(installmentOffer(1600, rule)).toEqual({ count: 3, cents: 534 });
    expect(installmentOffer(900, rule)).toBeNull();
    expect(installmentOffer(12000, { ...rule, interestFree: 1 })).toBeNull();
  });

  it("fica desligado até a loja informar quantas parcelas assume", () => {
    expect(parseStoreConfig([]).installments).toEqual({ interestFree: 1, minInstallmentCents: 500 });
    expect(() => validateStoreSettings({ "pricing.interest_free_installments": 30 })).toThrow("interest_free");
  });
});

describe("vitrine e marca", () => {
  const banner = { image: "https://cdn.example/b.jpg", title: "Novidades", link: "/produtos" };

  it("começa sem banners e com os destaques", () => {
    const store = parseStoreConfig([]);
    expect(store.banners).toEqual([]);
    expect(store.showcases).toEqual([{ title: "Destaques", source: "featured", category: null, limit: 3 }]);
    expect(store.faviconUrl).toBeNull();
  });

  it("lê banners e vitrines", () => {
    const store = parseStoreConfig(
      rows({ "home.banners": [banner], "home.showcases": [{ title: "Linho", source: "category", category: "linho" }] }),
    );
    expect(store.banners).toMatchObject([banner]);
    expect(store.showcases).toEqual([{ title: "Linho", source: "category", category: "linho", limit: 4 }]);
  });

  it.each(["javascript:alert(1)", "//golpe.example", "http://sem-tls.example", "/\\golpe"])(
    "recusa o link %j",
    (link) => {
      expect(() => validateStoreSettings({ "home.banners": [{ ...banner, link }] })).toThrow("home.banners");
    },
  );
});

describe("termos de busca", () => {
  it("tira acentos, repetidos e excesso", () => {
    expect(searchTerms("  Algodão  CRU algodao ")).toEqual(["algodao", "cru"]);
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(6);
    expect(searchTerms("%_")).toEqual(["%_"]);
    expect(searchTerms("   ")).toEqual([]);
  });
});
