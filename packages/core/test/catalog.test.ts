import { describe, expect, it } from "vitest";
import {
  cutRules,
  detectImageType,
  formatLength,
  formatMoney,
  inheritSpecs,
  inheritText,
  parseCatalogQuery,
  publicImageUrl,
  variantPriceCents,
} from "../src";

describe("herança entre variante e produto", () => {
  it("usa o preço da variante, ou o do produto quando ela não tem", () => {
    expect(variantPriceCents({ pricePerMeterCents: 1500 }, { pricePerMeterCents: 2000 })).toBe(1500);
    expect(variantPriceCents({ pricePerMeterCents: null }, { pricePerMeterCents: 2000 })).toBe(2000);
  });

  it("trata descrição em branco como ausente", () => {
    expect(inheritText("própria", "do produto")).toBe("própria");
    expect(inheritText("   ", "do produto")).toBe("do produto");
    expect(inheritText(null, "do produto")).toBe("do produto");
    expect(inheritText(null, "")).toBeNull();
  });

  it("usa as especificações da variante, ou as do produto", () => {
    expect(inheritSpecs({ a: "1" }, { b: "2" })).toEqual({ a: "1" });
    expect(inheritSpecs({}, { b: "2" })).toEqual({ b: "2" });
    expect(inheritSpecs(null, null)).toEqual({});
  });
});

describe("regra de corte", () => {
  const store = { minCm: 50, stepCm: 10 };

  it("usa a da loja quando o produto não define", () => {
    expect(cutRules({ minCutCm: null, cutStepCm: null }, store)).toEqual(store);
  });

  it("deixa o produto substituir cada valor", () => {
    expect(cutRules({ minCutCm: 100, cutStepCm: null }, store)).toEqual({ minCm: 100, stepCm: 10 });
  });
});

describe("formatação", () => {
  it("formata centavos em reais", () => {
    expect(formatMoney(249000).replace(/\s/g, " ")).toBe("R$ 2.490,00");
    expect(formatMoney(5).replace(/\s/g, " ")).toBe("R$ 0,05");
  });

  it("mostra centímetros abaixo de um metro e metros acima", () => {
    expect(formatLength(50)).toBe("50 cm");
    expect(formatLength(100)).toBe("1 m");
    expect(formatLength(4350)).toBe("43,5 m");
  });
});

describe("parseCatalogQuery", () => {
  it("tem padrões para uma busca vazia", () => {
    expect(parseCatalogQuery({})).toEqual({
      search: null,
      categories: [],
      minPriceCents: null,
      maxPriceCents: null,
      onSale: false,
      inStock: false,
      featured: false,
      sort: "name",
      page: 1,
    });
  });

  it("lê os filtros da URL, com preço em reais", () => {
    expect(
      parseCatalogQuery({
        busca: "  linho ",
        categoria: ["linho", "malhas"],
        preco_min: "10,5",
        preco_max: "99.90",
        promocao: "1",
        estoque: "1",
        destaque: "1",
        ordem: "menor-preco",
        pagina: "3",
      }),
    ).toEqual({
      search: "linho",
      categories: ["linho", "malhas"],
      minPriceCents: 1050,
      maxPriceCents: 9990,
      onSale: true,
      inStock: true,
      featured: true,
      sort: "price_asc",
      page: 3,
    });
  });

  it("aceita uma categoria só", () => {
    expect(parseCatalogQuery({ categoria: "linho" }).categories).toEqual(["linho"]);
  });

  it("ignora valores inválidos em vez de quebrar a página", () => {
    expect(
      parseCatalogQuery({
        busca: ["a", "b"],
        categoria: ["", "x y", "ok"],
        preco_min: "abc",
        preco_max: "-1",
        ordem: "hack",
        pagina: "0",
      }),
    ).toMatchObject({
      search: "a",
      categories: ["ok"],
      minPriceCents: null,
      maxPriceCents: null,
      sort: "name",
      page: 1,
    });
  });

  it("limita o tamanho da busca, o preço e a página", () => {
    const query = parseCatalogQuery({ busca: "a".repeat(500), preco_min: "99999999999", pagina: "1e12" });
    expect(query.search).toHaveLength(100);
    expect(query.minPriceCents).toBeNull();
    expect(query.page).toBe(1);
  });
});

describe("detectImageType", () => {
  const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array<number>(12).fill(0)]);

  it("reconhece JPEG, PNG e WebP pelo conteúdo", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff))).toEqual({ contentType: "image/jpeg", extension: "jpg" });
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.extension).toBe("png");
    expect(detectImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))?.extension).toBe("webp");
  });

  it("recusa SVG, texto e arquivo vazio", () => {
    expect(detectImageType(new TextEncoder().encode("<svg onload=alert(1)></svg>"))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });
});

describe("publicImageUrl", () => {
  it("junta o endereço público e a chave", () => {
    expect(publicImageUrl("https://img.example.test/", "products/1/a b.jpg")).toBe(
      "https://img.example.test/products/1/a%20b.jpg",
    );
  });

  it("devolve nulo sem endereço configurado ou sem imagem", () => {
    expect(publicImageUrl(undefined, "a.jpg")).toBeNull();
    expect(publicImageUrl("", "a.jpg")).toBeNull();
    expect(publicImageUrl("https://img.example.test", null)).toBeNull();
  });
});
