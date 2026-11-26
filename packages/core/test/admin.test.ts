import { describe, expect, it } from "vitest";
import { can, parseKeyValueLines, parseMoney, passwordProblem, slugify } from "../src";
import { hashPassword, verifyPassword } from "../src/passwords";

describe("permissões (AdminCatalogPermissionTest)", () => {
  const user = (role: "customer" | "store_staff" | "store_admin" | "platform_admin", permissions: string[] = []) => ({
    role,
    permissions,
  });
  const areas = ["panel", "catalog", "orders", "coupons", "settings", "users"] as const;
  const allowed = (u: ReturnType<typeof user>) => areas.filter((area) => can(u, area));

  it("quem cuida do catálogo não entra nas outras áreas", () => {
    expect(allowed(user("store_staff", ["catalog.manage"]))).toEqual(["panel", "catalog"]);
    expect(allowed(user("store_staff", ["orders.manage"]))).toEqual(["panel", "orders"]);
  });

  it("cliente e equipe sem permissão não entram", () => {
    expect(allowed(user("customer", ["catalog.manage"]))).toEqual([]);
    expect(allowed(user("store_staff"))).toEqual([]);
  });

  it("administradores acessam tudo", () => {
    expect(allowed(user("store_admin"))).toEqual([...areas]);
    expect(allowed(user("platform_admin"))).toEqual([...areas]);
  });

  it("permissão não abre áreas de administrador", () => {
    expect(can(user("store_staff", ["users.manage", "settings.manage"]), "users")).toBe(false);
  });
});

// O hash é lento de propósito.
describe("senhas", { timeout: 30_000 }, () => {
  it("guarda um hash com sal, e confere", async () => {
    const [a, b] = [await hashPassword("uma senha longa"), await hashPassword("uma senha longa")];
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(await verifyPassword("uma senha longa", a)).toBe(true);
    expect(await verifyPassword("outra senha longa", a)).toBe(false);
  });

  it("recusa hash malformado sem lançar erro", async () => {
    for (const bad of ["", "x", "scrypt$1$1", "bcrypt$a$b$c$d$e"]) {
      expect(await verifyPassword("a", bad)).toBe(false);
    }
  });

  it("exige tamanho mínimo e recusa o próprio e-mail", () => {
    expect(passwordProblem("curta", "a@example.test")).toContain("10");
    expect(passwordProblem("a@example.test", "a@example.test")).toContain("e-mail");
    expect(passwordProblem("x".repeat(201), "a@example.test")).toContain("longa");
    expect(passwordProblem("uma senha longa", "a@example.test")).toBeNull();
  });
});

describe("campos do painel", () => {
  it.each([
    ["24,90", 2490],
    ["1.234,56", 123456],
    ["R$ 10", 1000],
    ["10.5", 1050],
    ["0", 0],
  ])("lê o valor %s", (text, cents) => {
    expect(parseMoney(text)).toBe(cents);
  });

  it.each(["", "abc", "-1", "1,234", "1.2.3", "999999999999"])("recusa o valor %s", (text) => {
    expect(parseMoney(text)).toBeNull();
  });

  it("gera o endereço a partir do nome", () => {
    expect(slugify("  Algodão Cru 100% ")).toBe("algodao-cru-100");
    expect(slugify("!!!")).toBe("item");
  });

  it("lê linhas 'chave: valor'", () => {
    expect(parseKeyValueLines("Cor: Azul\n\n Tamanho : G: especial \nsem dois pontos\n: x")).toEqual({
      Cor: "Azul",
      Tamanho: "G: especial",
    });
  });
});
