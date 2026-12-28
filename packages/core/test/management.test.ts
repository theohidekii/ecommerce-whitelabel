import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "../src";
import { newTotpSecret, totpCode, totpUri, verifyTotp } from "../src/totp";

describe("planilha CSV", () => {
  it("vai e volta, com ponto e vírgula, aspas e quebra de linha", () => {
    const rows = [
      ["sku", "nome", "preco"],
      ["A-1", 'Linho "cru"; 2m\nsegunda linha', "89,90"],
    ];
    const text = toCsv(rows);
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(parseCsv(text)).toEqual(rows);
  });

  it("aceita vírgula como separador e ignora linhas vazias", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it.each(["=HYPERLINK(1)", "+55", "-cmd", "@x", "\tx"])("%j não vira fórmula no arquivo, e volta igual", (value) => {
    expect(toCsv([[value]])).toContain(`'${value}`);
    expect(parseCsv(toCsv([[value]]))[0]![0]).toBe(value);
  });

  it("mantém número negativo como número", () => {
    expect(parseCsv(toCsv([["-12,50"]]))[0]![0]).toBe("-12,50");
  });
});

describe("código de seis dígitos (TOTP)", () => {
  // Vetor da RFC 6238 (SHA-1): segredo "12345678901234567890".
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

  it("segue o padrão dos aplicativos autenticadores", () => {
    expect(totpCode(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpCode(secret, Math.floor(1111111109 / 30))).toBe("081804");
  });

  it("aceita o passo vizinho, e nunca o mesmo duas vezes", () => {
    const now = new Date(1111111109_000);
    const step = Math.floor(1111111109 / 30);
    expect(verifyTotp(secret, totpCode(secret, step - 1), now, null)).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step), now, step)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step - 3), now, null)).toBeNull();
    expect(verifyTotp(secret, "abc", now, null)).toBeNull();
  });

  it("gera segredos e o endereço para o aplicativo", () => {
    const fresh = newTotpSecret();
    expect(fresh).toMatch(/^[A-Z2-7]{32}$/);
    expect(newTotpSecret()).not.toBe(fresh);
    expect(totpUri(fresh, "a@b.com", "Minha Loja")).toBe(
      `otpauth://totp/Minha%20Loja:a%40b.com?secret=${fresh}&issuer=Minha%20Loja`,
    );
  });
});
