/** Permissões e leitura de campos do painel. */

export type Role = "customer" | "store_staff" | "store_admin" | "platform_admin";
export type Area = "panel" | "catalog" | "orders" | "coupons" | "settings" | "users";

/** Permissões que um administrador pode dar à equipe. */
export const staffPermissions = {
  "catalog.manage": "Produtos e estoque",
  "orders.manage": "Pedidos",
  "coupons.manage": "Cupons",
} as const;

const areaPermission: Partial<Record<Area, keyof typeof staffPermissions>> = {
  catalog: "catalog.manage",
  orders: "orders.manage",
  coupons: "coupons.manage",
};

/** Configurações e usuários são só de administradores. */
export function can(user: { role: Role; permissions: readonly string[] }, area: Area): boolean {
  if (user.role === "store_admin" || user.role === "platform_admin") return true;
  if (user.role !== "store_staff") return false;
  if (area === "panel") return Object.keys(staffPermissions).some((p) => user.permissions.includes(p));
  const needed = areaPermission[area];
  return !!needed && user.permissions.includes(needed);
}

export const MIN_PASSWORD_LENGTH = 10;

export function passwordProblem(password: string, email: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use ao menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (password.length > 200) return "Senha longa demais.";
  return password.toLowerCase() === email.toLowerCase() ? "A senha não pode ser o e-mail." : null;
}

/** "1.234,56" vira 123456 centavos. Nulo se não for um valor. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/R\$|\s/g, "");
  const match = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(clean) ?? /^(\d+)\.(\d{1,2})$/.exec(clean);
  if (!match) return null;
  const cents = Number(match[1]!.replaceAll(".", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents <= 2_000_000_000 ? cents : null;
}

export function slugify(text: string) {
  const slug = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "item";
}

/** Uma entrada "chave: valor" por linha (ficha técnica, opções). */
export function parseKeyValueLines(text: string): Record<string, string> {
  const entries = text.split("\n").flatMap((line) => {
    const at = line.indexOf(":");
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    return at > 0 && key && value ? [[key.slice(0, 60), value.slice(0, 300)] as const] : [];
  });
  return Object.fromEntries(entries);
}
