import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  changePassword,
  createUser,
  getSessionUser,
  listTeam,
  login,
  logout,
  resetPassword,
  updateUserAccess,
} from "../src/auth";
import { createDb, type Db } from "../src/client";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

// O hash de senha é lento de propósito.
vi.setConfig({ testTimeout: 30_000 });

let db: TestDatabase;
let client: Db;

beforeAll(async () => {
  db = await createTestDatabase({ seed: false });
  client = createDb(db.url);
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

const password = "senha bem comprida";
let sequence = 0;

async function admin(role: "store_admin" | "store_staff" | "customer" = "store_admin") {
  const email = `user${++sequence}@example.test`;
  const id = await createUser(client, { name: "U", email, password, role });
  return { id, email };
}

const enter = (email: string, secret = password, ipAddress: string | null = null) =>
  login(client, { email, password: secret, ipAddress });

async function session(email: string) {
  const result = await enter(email);
  if (!result.ok) throw new Error(result.reason);
  return result.token;
}

describe("login", () => {
  it("abre uma sessão e guarda só o hash do token", async () => {
    const { email, id } = await admin();
    const token = await session(email.toUpperCase());
    expect(await getSessionUser(client, token)).toMatchObject({ id, email, role: "store_admin" });
    const row = await one<{ token_hash: string }>(db.pool, "SELECT token_hash FROM sessions WHERE user_id = $1", [id]);
    expect(row.token_hash).not.toContain(token);
  });

  it("responde igual para e-mail inexistente, senha errada e cliente sem acesso", async () => {
    const { email } = await admin();
    const customer = await admin("customer");
    for (const result of [await enter("ninguem@example.test"), await enter(email, "x"), await enter(customer.email)]) {
      expect(result).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("bloqueia depois de cinco erros, mesmo com a senha certa, e libera depois", async () => {
    const { email, id } = await admin();
    for (let i = 0; i < 5; i++) await enter(email, "errada");
    expect((await enter(email)).ok).toBe(false);
    await db.pool.query("UPDATE login_attempts SET locked_until = now() - interval '1 second' WHERE user_id = $1", [id]);
    expect((await enter(email)).ok).toBe(true);
  });

  it("conta bloqueada responde igual a senha errada", async () => {
    const { email } = await admin();
    for (let i = 0; i < 5; i++) await enter(email, "errada");
    expect(await enter(email)).toEqual({ ok: false, reason: "invalid" });
    expect(await enter(email, "errada")).toEqual({ ok: false, reason: "invalid" });
  });

  it("erros vindos de um endereço não bloqueiam quem entra de outro", async () => {
    const { email } = await admin();
    for (let i = 0; i < 20; i++) await enter(email, "errada", "203.0.113.1");
    expect((await enter(email, password, "203.0.113.1")).ok).toBe(false);
    expect((await enter(email, password, "198.51.100.2")).ok).toBe(true);
  });

  it("muitos endereços juntos ainda bloqueiam a conta", async () => {
    const { email, id } = await admin();
    for (let source = 0; source < 10; source++) {
      await Promise.all(Array.from({ length: 5 }, () => enter(email, "errada", `203.0.113.${source}`)));
    }
    expect((await enter(email, password, "198.51.100.3")).ok).toBe(false);
    await db.pool.query("UPDATE users SET locked_until = now() - interval '1 second' WHERE id = $1", [id]);
    expect((await enter(email, password, "198.51.100.3")).ok).toBe(true);
  });

  it("tentativas simultâneas não passam do limite", async () => {
    const { email, id } = await admin();
    await Promise.all(Array.from({ length: 12 }, () => enter(email, "errada")));
    expect((await enter(email)).ok).toBe(false);
    // Só cinco contaram; as outras pararam antes de valer como tentativa.
    expect(await one(db.pool, "SELECT failed_login_attempts FROM users WHERE id = $1", [id])).toEqual({
      failed_login_attempts: 5,
    });
  });

  it("zera a contagem quando acerta", async () => {
    const { email } = await admin();
    for (let i = 0; i < 4; i++) await enter(email, "errada");
    await session(email);
    for (let i = 0; i < 4; i++) await enter(email, "errada");
    expect((await enter(email)).ok).toBe(true);
  });

  it("não abre sessão se a senha mudou enquanto era conferida", async () => {
    const { email, id } = await admin();
    const pending = enter(email);
    // Chega depois da leitura do usuário e antes do fim da conferência (scrypt é lento).
    await new Promise((done) => setTimeout(done, 40));
    await db.pool.query("UPDATE users SET password_hash = 'trocada' WHERE id = $1", [id]);
    expect((await pending).ok).toBe(false);
    expect(await one(db.pool, "SELECT count(*)::int AS total FROM sessions WHERE user_id = $1", [id])).toEqual({
      total: 0,
    });
  });
});

describe("sessão", () => {
  it("termina no logout e ao expirar", async () => {
    const { email, id } = await admin();
    const [first, second] = [await session(email), await session(email)];
    await logout(client, first);
    expect(await getSessionUser(client, first)).toBeNull();
    expect(await getSessionUser(client, second)).not.toBeNull();
    await db.pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [id]);
    expect(await getSessionUser(client, second)).toBeNull();
  });

  it("ignora token vazio ou inventado", async () => {
    expect(await getSessionUser(client, null)).toBeNull();
    expect(await getSessionUser(client, "inventado")).toBeNull();
  });
});

describe("senha e acesso", () => {
  it("troca a senha conferindo a atual e encerra as outras sessões", async () => {
    const { email, id } = await admin();
    const [current, other] = [await session(email), await session(email)];
    await expect(
      changePassword(client, { userId: id, current: "errada", next: "outra senha comprida", keepToken: current }),
    ).rejects.toThrow("atual");
    await expect(
      changePassword(client, { userId: id, current: password, next: "curta", keepToken: current }),
    ).rejects.toThrow("10");
    await changePassword(client, { userId: id, current: password, next: "outra senha comprida", keepToken: current });
    expect(await getSessionUser(client, current)).toMatchObject({ mustChangePassword: false });
    expect(await getSessionUser(client, other)).toBeNull();
    expect((await enter(email, "outra senha comprida")).ok).toBe(true);
  });

  it("redefinir obriga a trocar e derruba as sessões", async () => {
    const { email } = await admin();
    const token = await session(email);
    await resetPassword(client, email, "provisoria comprida");
    expect(await getSessionUser(client, token)).toBeNull();
    const result = await enter(email, "provisoria comprida");
    expect(result.ok && (await getSessionUser(client, result.token))?.mustChangePassword).toBe(true);
  });

  it("recusa e-mail repetido", async () => {
    const { email } = await admin();
    await expect(createUser(client, { name: "x", email, password, role: "store_staff" })).rejects.toThrow("e-mail");
  });

  it("dá e retira permissões, sem deixar a loja sem administrador", async () => {
    await db.pool.query("DELETE FROM users");
    const boss = await admin();
    const helper = await admin("store_staff");
    await updateUserAccess(client, boss.id, helper.id, { role: "store_staff", permissions: ["catalog.manage", "x"] });
    expect((await listTeam(client)).find((u) => u.id === helper.id)?.permissions).toEqual(["catalog.manage"]);
    await expect(
      updateUserAccess(client, boss.id, boss.id, { role: "store_staff", permissions: [] }),
    ).rejects.toThrow("próprio");
    const token = await session(helper.email);
    await updateUserAccess(client, boss.id, helper.id, { role: "customer", permissions: [] });
    expect(await getSessionUser(client, token)).toBeNull();
  });
});
