import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

/** Servidor Postgres descartável; cada arquivo de teste cria (e apaga) o próprio banco. */
const adminUrl = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:55999/postgres";

const sqlFile = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

export async function createTestDatabase({ schema = "schema.sql", seed = true } = {}) {
  const name = `test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
  await pool.query(sqlFile(schema));
  if (seed) await pool.query(sqlFile("seed.sql"));

  return {
    pool,
    url: url.toString(),
    async drop() {
      await pool.end();
      // O pool fecha antes de o servidor encerrar as sessões. Apagar o banco nesse
      // intervalo derruba a conexão com um erro que ninguém trata.
      for (let attempt = 0; attempt < 200; attempt++) {
        const { rowCount } = await admin.query("SELECT 1 FROM pg_stat_activity WHERE datname = $1", [name]);
        if (!rowCount) break;
        await new Promise((done) => setTimeout(done, 10));
      }
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

export async function one<T = Record<string, unknown>>(
  db: pg.Pool | pg.PoolClient,
  text: string,
  values: unknown[] = [],
): Promise<T> {
  const { rows } = await db.query(text, values);
  if (!rows[0]) throw new Error(`Nenhuma linha: ${text}`);
  return rows[0] as T;
}

let sequence = 0;

/** Rolo novo com a metragem pedida, para os testes não dependerem uns dos outros. */
export async function createRoll(db: pg.Pool, lengthCm: number) {
  const { id } = await one<{ id: string }>(
    db,
    `INSERT INTO stock_units (variant_id, code, dye_lot)
     SELECT id, $1, 'T1' FROM product_variants WHERE sku = 'TRI-AZUL' RETURNING id`,
    [`TEST-${++sequence}`],
  );
  await db.query(
    `INSERT INTO stock_ledger (stock_unit_id, entry_type, length_cm) VALUES ($1, 'receipt', $2)`,
    [id, lengthCm],
  );
  return id;
}

/** Pedido de convidado com um item; devolve o id do item. */
export async function createOrderItem(db: pg.Pool, lengthCm = 100) {
  const { id } = await one<{ id: string }>(
    db,
    `WITH o AS (INSERT INTO orders (guest_token) VALUES (gen_random_uuid()) RETURNING id)
     INSERT INTO order_items (order_id, product_id, variant_id, length_cm, price_per_meter_cents, snapshot)
     SELECT o.id, v.product_id, v.id, $1, 2490, '{}'::jsonb
     FROM o, product_variants v WHERE v.sku = 'TRI-AZUL'
     RETURNING id`,
    [lengthCm],
  );
  return id;
}

export const reserveSql = `
  INSERT INTO reservations (stock_unit_id, order_item_id, length_cm, expires_at)
  VALUES ($1, $2, $3, now() + interval '30 minutes') RETURNING id`;

export const saleSql = `
  INSERT INTO stock_ledger (stock_unit_id, entry_type, length_cm, reservation_id)
  VALUES ($1, 'sale', $2, $3)`;
