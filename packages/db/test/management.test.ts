import { totpCode } from "@skale/core/totp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getSessionUser, confirmTotp, createUser, disableTotp, login, resetPassword, startTotp, totpEnabled } from "../src/auth";
import { createDb, type Db } from "../src/client";
import { exportCatalog, importCatalog } from "../src/import";
import { exportOrders, lowStock, salesReport } from "../src/reports";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

vi.setConfig({ testTimeout: 40_000 });

let db: TestDatabase;
let client: Db;

beforeAll(async () => {
  db = await createTestDatabase();
  client = createDb(db.url);
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

describe("relatórios", () => {
  it("soma só pedidos pagos do período, por dia de São Paulo, e desconta reembolsos", async () => {
    await db.pool.query(`
      WITH o AS (
        INSERT INTO orders (guest_token, status, subtotal_cents, total_cents, paid_at) VALUES
          (gen_random_uuid(), 'paid', 10000, 10000, '2026-03-10 02:30:00+00'),
          (gen_random_uuid(), 'delivered', 5000, 5000, '2026-03-10 15:00:00+00'),
          (gen_random_uuid(), 'canceled', 9999, 9999, '2026-03-10 15:00:00+00'),
          (gen_random_uuid(), 'pending', 7777, 7777, NULL),
          (gen_random_uuid(), 'paid', 100, 100, '2026-05-01 15:00:00+00')
        RETURNING id, total_cents
      )
      INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price_cents, snapshot)
      SELECT o.id, v.product_id, v.id, 100, o.total_cents, '{"productName":"Tricoline","sku":"TRI-AZUL","options":{}}'::jsonb
      FROM o, product_variants v WHERE v.sku = 'TRI-AZUL'`);
    const report = await salesReport(client, "2026-03-01", "2026-03-31");
    expect(report).toMatchObject({ orders: 2, revenueCents: 15000, averageCents: 7500, refundedCents: 0 });
    expect(report.days).toEqual([
      { day: "2026-03-09", orders: 1, revenueCents: 10000 },
      { day: "2026-03-10", orders: 1, revenueCents: 5000 },
    ]);
    expect(report.products).toMatchObject([{ name: "Tricoline", revenueCents: 15000 }]);
  });

  it("lista o que está acabando", async () => {
    const all = await lowStock(client, 100_000);
    expect(all.length).toBeGreaterThan(3);
    expect(await lowStock(client, 0)).toEqual([]);
    expect(all[0]).toMatchObject({ sku: expect.any(String), available: expect.any(Number) });
  });
});

describe("importação de produtos", () => {
  const header = ["sku", "produto", "categoria", "preco", "opcoes", "peso_g", "comprimento_cm", "largura_cm", "altura_mm", "entrada_estoque", "ativo"];
  const unit = { symbol: "un", scale: 1, min: 1, step: 1, singleLot: false };
  const run = (rows: string[][], apply = true) => importCatalog(client, 1, [header, ...rows], { unit, apply });
  const shirt = ["CAM-P", "Camiseta", "Malhas", "39,90", "Tamanho: P", "200", "30", "20", "20", "5", "sim"];
  const count = async (sql: string) => (await one<{ n: number }>(db.pool, sql)).n;

  it("só conferir não grava; aplicar cria produto, variantes e estoque", async () => {
    const big = ["CAM-G", "Camiseta", "", "44,90", "Tamanho: G", "", "", "", "", "3", ""];
    expect(await run([shirt, big], false)).toMatchObject({ created: 2, updated: 0, errors: [] });
    expect(await count("SELECT count(*)::int AS n FROM products WHERE name = 'Camiseta'")).toBe(0);
    expect(await run([shirt, big])).toMatchObject({ created: 2, errors: [] });
    expect(await count("SELECT count(*)::int AS n FROM product_variants WHERE sku LIKE 'CAM-%'")).toBe(2);
    expect(await count("SELECT available::int AS n FROM variant_availability va JOIN product_variants v ON v.id = va.variant_id WHERE v.sku = 'CAM-P'")).toBe(5);
  });

  it("atualiza pelo SKU, sem mexer no que veio vazio", async () => {
    expect(await run([["CAM-P", "", "", "29,90", "", "", "", "", "", "", "não"]])).toMatchObject({ updated: 1, errors: [] });
    const row = await one<{ price_cents: number; active: boolean; name: string }>(
      db.pool,
      "SELECT coalesce(v.price_cents, p.price_cents) AS price_cents, v.active, p.name FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.sku = 'CAM-P'",
    );
    expect(row).toEqual({ price_cents: 2990, active: false, name: "Camiseta" });
  });

  it("com uma linha errada, nada é gravado e cada erro diz a linha", async () => {
    const good = ["NOVO-1", "Meia", "Malhas", "9,90", "", "50", "10", "10", "10", "1", ""];
    const bad = ["NOVO-2", "Boné", "Não existe", "abc", "", "", "", "", "", "", ""];
    const result = await run([good, bad]);
    expect(result.errors).toMatchObject([{ line: 3 }]);
    expect(await count("SELECT count(*)::int AS n FROM product_variants WHERE sku LIKE 'NOVO-%'")).toBe(0);
  });

  it("recusa planilha sem a coluna sku", async () => {
    await expect(importCatalog(client, 1, [["nome"], ["x"]], { unit, apply: true })).rejects.toThrow("sku");
  });
});

describe("segundo fator", () => {
  const key = Buffer.alloc(32, 7).toString("base64");
  const password = "senha bem comprida";
  const step = () => Math.floor(Date.now() / 30_000);
  const enter = (email: string, code?: string) => login(client, { email, password, code, secretKey: key });

  it("depois de ligado, a senha sozinha não entra, e o código não se repete", async () => {
    const id = await createUser(client, { name: "A", email: "2fa@example.test", password, role: "store_admin" });
    const secret = await startTotp(client, id, key);
    // Ainda não confirmado: continua entrando só com a senha.
    const early = await enter("2fa@example.test");
    expect(early.ok).toBe(true);
    await expect(confirmTotp(client, id, "000000", key)).rejects.toThrow("Código");
    const recovery = await confirmTotp(client, id, totpCode(secret, step() - 1), key);
    expect(recovery).toHaveLength(8);
    expect(await totpEnabled(client, id)).toBe(true);
    // A sessão aberta antes de ligar não sobrevive.
    expect(await getSessionUser(client, early.ok ? early.token : "")).toBeNull();
    // Chave de cifra trocada: recusa em vez de falhar com erro interno.
    expect(await login(client, { email: "2fa@example.test", password, code: "123456", secretKey: Buffer.alloc(32, 1).toString("base64") })).toEqual({ ok: false, reason: "invalid" });
    const stored = await one<{ totp_secret: string; totp_recovery: string[] }>(db.pool, "SELECT totp_secret, totp_recovery FROM users WHERE id = $1", [id]);
    expect(stored.totp_secret).not.toContain(secret);
    expect(stored.totp_recovery).not.toContain(recovery[0]);

    expect(await enter("2fa@example.test")).toEqual({ ok: false, reason: "code_required" });
    expect(await login(client, { email: "2fa@example.test", password: "errada", secretKey: key })).toEqual({ ok: false, reason: "invalid" });
    const code = totpCode(secret, step());
    expect((await enter("2fa@example.test", code)).ok).toBe(true);
    expect((await enter("2fa@example.test", code)).ok).toBe(false);

    // Código de recuperação vale uma vez.
    expect((await enter("2fa@example.test", recovery[0])).ok).toBe(true);
    expect((await enter("2fa@example.test", recovery[0])).ok).toBe(false);

    await expect(disableTotp(client, id, "errada")).rejects.toThrow();
    await disableTotp(client, id, password);
    expect((await enter("2fa@example.test")).ok).toBe(true);
  });

  it("redefinir a senha desliga o segundo fator de quem perdeu o celular", async () => {
    const id = await createUser(client, { name: "B", email: "perdi@example.test", password, role: "store_staff" });
    const secret = await startTotp(client, id, key);
    await confirmTotp(client, id, totpCode(secret, step()), key);
    await resetPassword(client, "perdi@example.test", "provisoria comprida");
    expect(await totpEnabled(client, id)).toBe(false);
  });
});

describe("exportar", () => {
  it("catálogo reimporta sem mudar nada, e pedidos saem com registro de quem baixou", async () => {
    const catalog = await exportCatalog(client);
    const unit = { symbol: "un", scale: 1, min: 1, step: 1, singleLot: false };
    const stock = async () => (await one<{ n: number }>(db.pool, "SELECT sum(available)::int AS n FROM variant_availability")).n;
    const before = await stock();
    const result = await importCatalog(client, 1, catalog, { unit, apply: true });
    expect(result).toMatchObject({ created: 0, updated: catalog.length - 1, errors: [] });
    expect(await stock()).toBe(before);
    expect(await exportCatalog(client)).toEqual(catalog);

    const orders = await exportOrders(client, "2026-01-01", "2030-12-31", 1);
    expect(orders[0]).toContain("cpf");
    expect(orders.length).toBeGreaterThan(1);
    expect((await one<{ n: number }>(db.pool, "SELECT count(*)::int AS n FROM audit_log WHERE action = 'orders_exported'")).n).toBe(1);
  });
});
