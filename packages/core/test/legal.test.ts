import { describe, expect, it } from "vitest";
import {
  buildLegalPage,
  formatDocument,
  isValidDocument,
  legalIdentification,
  missingLegalData,
  parseLegalText,
  parseStoreConfig,
  validateStoreSettings,
} from "../src";

const rows = (settings: Record<string, unknown>) =>
  Object.entries(settings).map(([key, value]) => ({ key, value }));

const complete = {
  "store.name": "Loja Teste",
  "legal.name": "Comércio Teste Ltda",
  "legal.document": "11.222.333/0001-81",
  "contact.email": "contato@example.test",
  "contact.address": "Rua A, 1, Cidade/UF",
};

const textOf = (page: ReturnType<typeof buildLegalPage>) =>
  [page.title, ...page.sections.flatMap((s) => [s.heading ?? "", ...s.paragraphs])].join("\n");

describe("CNPJ e CPF", () => {
  it.each(["11.222.333/0001-81", "11222333000181", "529.982.247-25", "12.ABC.345/01DE-35"])("aceita %s", (value) => {
    expect(isValidDocument(value)).toBe(true);
  });

  it.each(["11.222.333/0001-80", "00000000000000", "11111111111", "123", "", "12ABC34501DE36"])(
    "recusa %s",
    (value) => {
      expect(isValidDocument(value)).toBe(false);
    },
  );

  it("formata para exibir", () => {
    expect(formatDocument("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatDocument("12abc34501de35")).toBe("12.ABC.345/01DE-35");
    expect(formatDocument("52998224725")).toBe("529.982.247-25");
  });
});

describe("configuração legal", () => {
  it("guarda o documento sem pontuação", () => {
    expect(parseStoreConfig(rows(complete)).legal).toMatchObject({
      name: "Comércio Teste Ltda",
      document: "11222333000181",
    });
    expect(parseStoreConfig([]).legal).toEqual({
      name: null,
      document: null,
      texts: { privacy: null, terms: null, returns: null },
    });
  });

  it("recusa documento inválido ao gravar", () => {
    expect(() => validateStoreSettings({ "legal.document": "123" })).toThrow("legal.document");
  });

  it("diz o que falta para publicar a loja", () => {
    expect(missingLegalData(parseStoreConfig([]))).toEqual([
      "razão social ou nome completo",
      "CNPJ ou CPF",
      "endereço",
      "e-mail de contato",
    ]);
    expect(missingLegalData(parseStoreConfig(rows(complete)))).toEqual([]);
  });

  it("monta a identificação do rodapé só com o que existe", () => {
    expect(legalIdentification(parseStoreConfig(rows(complete)))).toBe(
      "Comércio Teste Ltda · CNPJ 11.222.333/0001-81",
    );
    expect(legalIdentification(parseStoreConfig(rows({ "legal.document": "52998224725" })))).toBe(
      "CPF 529.982.247-25",
    );
    expect(legalIdentification(parseStoreConfig([]))).toBeNull();
  });
});

describe("páginas legais", () => {
  const store = parseStoreConfig(rows(complete));

  it.each(["privacy", "terms", "returns"] as const)("a página %s identifica o fornecedor", (kind) => {
    const text = textOf(buildLegalPage(kind, store));
    expect(text).toContain("Comércio Teste Ltda");
    expect(text).toContain("11.222.333/0001-81");
    expect(text).toContain("contato@example.test");
    expect(text).not.toMatch(/undefined|null|\[|\{/);
  });

  it("sem dados, não inventa nem deixa lacunas", () => {
    for (const kind of ["privacy", "terms", "returns"] as const) {
      const text = textOf(buildLegalPage(kind, parseStoreConfig([])));
      expect(text).not.toMatch(/undefined|null|CNPJ \s|\(\s*\)/);
      expect(text).toContain("canais de contato");
    }
  });

  it("a política cobre o que a loja realmente coleta e compartilha", () => {
    const text = textOf(buildLegalPage("privacy", store));
    for (const item of ["CPF", "e-mail", "endereço", "Mercado Pago", "ViaCEP", "cookie", "Lei 13.709", "ANPD"]) {
      expect(text).toContain(item);
    }
  });

  it("trocas: arrependimento em 7 dias com devolução do frete e prazos de garantia", () => {
    const text = textOf(buildLegalPage("returns", store));
    expect(text).toContain("7 dias");
    expect(text).toContain("inclusive o frete");
    expect(text).toContain("30 dias");
    expect(text).toContain("90 dias");
    expect(text).toContain("artigo 49");
  });

  it("o texto da loja substitui o modelo", () => {
    const custom = parseStoreConfig(rows({ ...complete, "legal.terms_text": "## Meu título\n\nMeu texto." }));
    expect(buildLegalPage("terms", custom).sections).toEqual([{ heading: "Meu título", paragraphs: ["Meu texto."] }]);
  });
});

describe("texto próprio", () => {
  it("separa títulos e parágrafos", () => {
    expect(parseLegalText("Abertura.\r\n\r\n## Um\r\nlinha 1\r\nlinha 2\r\n\r\noutro\r\n## Dois")).toEqual([
      { heading: null, paragraphs: ["Abertura."] },
      { heading: "Um", paragraphs: ["linha 1\nlinha 2", "outro"] },
      { heading: "Dois", paragraphs: [] },
    ]);
  });
});
