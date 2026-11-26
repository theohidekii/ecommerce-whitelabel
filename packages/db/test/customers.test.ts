import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createUser, getSessionUser, listTeam, login, updateUserAccess } from "../src/auth";
import { createDb, type Db } from "../src/client";
import {
  accountLinkWorks,
  deleteAddress,
  issueAccountLink,
  listAddresses,
  listCustomerOrders,
  saveAddress,
  setPasswordWithLink,
} from "../src/customers";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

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
const nextEmail = () => `cliente${++sequence}@example.test`;
const enter = (email: string, secret = password, audience: "customer" | "staff" = "customer") =>
  login(client, { email, password: secret, audience });

/** Conta pronta: pediu o cadastro e definiu a senha pelo link. */
async function customer(email = nextEmail()) {
  const link = (await issueAccountLink(client, { email, name: "Cliente Teste" }))!;
  const done = await setPasswordWithLink(client, { token: link.token, password });
  return { email, session: done.token };
}

describe("cadastro", () => {
  it("só vira conta utilizável depois que a senha é definida pelo link", async () => {
    const email = nextEmail();
    const link = (await issueAccountLink(client, { email: ` ${email.toUpperCase()} `, name: "Maria Silva" }))!;
    expect(link).toMatchObject({ email, name: "Maria Silva", existing: false });
    expect((await enter(email)).ok).toBe(false);
    expect(await accountLinkWorks(client, link.token)).toBe(true);

    const done = await setPasswordWithLink(client, { token: link.token, password });
    expect(await getSessionUser(client, done.token)).toMatchObject({ email, role: "customer" });
    expect((await enter(email)).ok).toBe(true);
  });

  it("guarda só o hash do link, que vale uma vez", async () => {
    const link = (await issueAccountLink(client, { email: nextEmail(), name: "Ana Souza" }))!;
    const { total } = await one<{ total: number }>(
      db.pool,
      "SELECT count(*)::int AS total FROM password_reset_tokens WHERE token_hash = $1",
      [link.token],
    );
    expect(total).toBe(0);
    await setPasswordWithLink(client, { token: link.token, password });
    await expect(setPasswordWithLink(client, { token: link.token, password: "outra senha boa" })).rejects.toThrow(
      "link",
    );
    expect(await accountLinkWorks(client, link.token)).toBe(false);
  });

  it("recusa link vencido, inventado e senha fraca (sem gastar o link)", async () => {
    const link = (await issueAccountLink(client, { email: nextEmail(), name: "Ana Souza" }))!;
    await expect(setPasswordWithLink(client, { token: link.token, password: "curta" })).rejects.toThrow("10");
    expect(await accountLinkWorks(client, link.token)).toBe(true);
    await db.pool.query("UPDATE password_reset_tokens SET expires_at = now() - interval '1 second'");
    await expect(setPasswordWithLink(client, { token: link.token, password })).rejects.toThrow("link");
    await expect(setPasswordWithLink(client, { token: "inventado", password })).rejects.toThrow("link");
  });

  it("um link novo anula o anterior", async () => {
    const email = nextEmail();
    const first = (await issueAccountLink(client, { email, name: "Ana Souza" }))!;
    const second = (await issueAccountLink(client, { email }))!;
    expect(await accountLinkWorks(client, first.token)).toBe(false);
    expect(await accountLinkWorks(client, second.token)).toBe(true);
  });

  it("limita os e-mails por endereço, mesmo com pedidos simultâneos", async () => {
    const email = nextEmail();
    const links = await Promise.all(
      Array.from({ length: 8 }, () => issueAccountLink(client, { email, name: "Ana Souza" })),
    );
    expect(links.filter(Boolean)).toHaveLength(3);
  });

  it("esquecer a senha não cria conta", async () => {
    expect(await issueAccountLink(client, { email: "ninguem@example.test" })).toBeNull();
    expect(await enter("ninguem@example.test")).toEqual({ ok: false, reason: "invalid" });
  });

  it("não manda link para a equipe", async () => {
    const email = nextEmail();
    await createUser(client, { name: "Dono", email, password, role: "store_admin" });
    expect(await issueAccountLink(client, { email, name: "Intruso" })).toBeNull();
  });

  it("cadastrar de novo uma conta pronta não muda nada até usar o link, que troca a senha", async () => {
    const { email, session } = await customer();
    const link = (await issueAccountLink(client, { email, name: "Outro Nome" }))!;
    expect(link).toMatchObject({ existing: true, name: "Cliente Teste" });
    expect((await enter(email)).ok).toBe(true);
    await setPasswordWithLink(client, { token: link.token, password: "senha totalmente nova" });
    expect(await getSessionUser(client, session)).toBeNull();
    expect((await enter(email)).ok).toBe(false);
    expect((await enter(email, "senha totalmente nova")).ok).toBe(true);
  });
});

describe("clientes e equipe não se misturam", () => {
  it("cada login aceita só o seu público", async () => {
    const { email } = await customer();
    expect((await enter(email, password, "staff")).ok).toBe(false);
    const staff = nextEmail();
    await createUser(client, { name: "Equipe", email: staff, password, role: "store_staff" });
    expect((await enter(staff, password, "customer")).ok).toBe(false);
    expect((await enter(staff, password, "staff")).ok).toBe(true);
  });

  it("incluir na equipe um e-mail que já é cliente troca a senha e derruba as sessões e links", async () => {
    const { email, session } = await customer();
    const link = (await issueAccountLink(client, { email }))!;
    const id = await createUser(client, {
      name: "Novo na equipe",
      email,
      password: "provisoria comprida",
      role: "store_staff",
      mustChangePassword: true,
    });
    expect((await listTeam(client)).map((u) => u.id)).toContain(id);
    expect(await getSessionUser(client, session)).toBeNull();
    await expect(setPasswordWithLink(client, { token: link.token, password })).rejects.toThrow("link");
    expect((await enter(email, "provisoria comprida", "staff")).ok).toBe(true);
  });

  it("quem sai da equipe não entra como cliente sem definir senha pelo e-mail", async () => {
    const boss = await createUser(client, { name: "Chefe", email: nextEmail(), password, role: "store_admin" });
    const email = nextEmail();
    const id = await createUser(client, { name: "Saiu", email, password, role: "store_staff" });
    await updateUserAccess(client, boss, id, { role: "customer", permissions: [] });
    expect((await enter(email)).ok).toBe(false);
  });
});

describe("cliente que passou pela equipe", () => {
  it("ao sair, só volta a entrar definindo a senha pelo e-mail", async () => {
    const boss = await createUser(client, { name: "Chefe", email: nextEmail(), password, role: "store_admin" });
    const { email } = await customer();
    const id = await createUser(client, { name: "Temporário", email, password: "provisoria comprida", role: "store_staff" });
    await updateUserAccess(client, boss, id, { role: "customer", permissions: [] });
    expect((await enter(email, "provisoria comprida")).ok).toBe(false);
  });
});

describe("minha conta", () => {
  const address = { zipCode: "01001000", street: "Praça", number: "1", district: "Sé", city: "São Paulo", state: "SP" };

  it("mostra os pedidos feitos com o e-mail confirmado, sem carrinhos", async () => {
    const email = nextEmail();
    await db.pool.query(
      `INSERT INTO orders (guest_token, status, customer_email) VALUES
        (gen_random_uuid(), 'paid', $1), (gen_random_uuid(), 'canceled', upper($1)),
        (gen_random_uuid(), 'cart', $1), (gen_random_uuid(), 'paid', 'outra@example.test')`,
      [email],
    );
    const found = await listCustomerOrders(client, email);
    expect(found.map((order) => order.status).sort()).toEqual(["canceled", "paid"]);
    expect(found[0]?.guestToken).toBeTruthy();
  });

  it("guarda endereços sem repetir, no máximo cinco, e só o dono apaga", async () => {
    const a = await customer();
    const b = await customer();
    const userA = (await getSessionUser(client, a.session))!.id;
    const userB = (await getSessionUser(client, b.session))!.id;
    await saveAddress(client, userA, address);
    await saveAddress(client, userA, address);
    expect(await listAddresses(client, userA)).toHaveLength(1);
    for (let i = 2; i <= 8; i++) await saveAddress(client, userA, { ...address, number: String(i) });
    const saved = await listAddresses(client, userA);
    expect(saved).toHaveLength(5);
    expect(saved[0]?.number).toBe("8");
    await deleteAddress(client, userB, saved[0]!.id);
    expect(await listAddresses(client, userA)).toHaveLength(5);
    await deleteAddress(client, userA, saved[0]!.id);
    expect(await listAddresses(client, userA)).toHaveLength(4);
  });
});
