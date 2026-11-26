import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../src/client";
import { createOrderQueue, type OrderJob, type OrderQueue } from "../src/queue";
import { createTestDatabase, type TestDatabase } from "./helpers";

let db: TestDatabase;
let client: Db;
let queue: OrderQueue;

beforeAll(async () => {
  db = await createTestDatabase({ seed: false });
  client = createDb(db.url);
  queue = await createOrderQueue(db.url);
});
afterAll(async () => {
  await queue.stop();
  await client.$client.end();
  await db.drop();
});

const jobs = async (orderId: number) =>
  (
    await db.pool.query<{ name: string; delayed: boolean }>(
      `SELECT name, start_after > now() + interval '20 minutes' AS delayed
       FROM pgboss.job WHERE (data->>'orderId')::int = $1 ORDER BY name`,
      [orderId],
    )
  ).rows;

describe("fila de avisos", () => {
  it("enfileira junto com a mudança do pedido", async () => {
    await client.transaction((tx) => queue.onStatusChange(tx, { orderId: 1, from: "cart", to: "pending" }));
    expect(await jobs(1)).toEqual([
      { name: "order.email", delayed: false },
      { name: "order.reminder", delayed: true },
    ]);
  });

  it("não deixa aviso se a mudança for desfeita", async () => {
    await expect(
      client.transaction(async (tx) => {
        await queue.onStatusChange(tx, { orderId: 2, from: "pending", to: "paid" });
        throw new Error("desfaz");
      }),
    ).rejects.toThrow("desfaz");
    expect(await jobs(2)).toEqual([]);
  });

  it("entrega o trabalho a quem processa, e repete o que falhar", async () => {
    const received: OrderJob[] = [];
    let attempts = 0;
    await client.transaction((tx) => queue.onStatusChange(tx, { orderId: 3, from: "pending", to: "paid" }));
    await queue.work(
      {
        email: async (job) => {
          if (job.orderId !== 3) return;
          if (++attempts === 1) throw new Error("servidor de e-mail fora do ar");
          received.push(job);
        },
        reminder: async () => {},
        purchase: async () => {},
        charges: async () => {},
      },
      { pollingIntervalSeconds: 0.5, retryDelaySeconds: 1 },
    );
    await expect.poll(() => received.length, { timeout: 20_000 }).toBe(1);
    expect(attempts).toBe(2);
    expect(received[0]).toEqual({ orderId: 3, from: "pending", to: "paid" });
  }, 30_000);
});
