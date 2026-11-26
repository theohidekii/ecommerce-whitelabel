/**
 * Fila de avisos e quem a processa. Sem "server-only": também é usada pelo
 * `instrumentation.ts`.
 */
import { buildOrderEmail, parseStoreConfig } from "@skale/core";
import { createDb, type Db } from "@skale/db/client";
import { getOrderById } from "@skale/db/orders";
import { createOrderQueue, type OrderJob, type OrderQueue } from "@skale/db/queue";
import { listStoreSettings } from "@skale/db/settings";
import { createMailer, smtpConfigFromEnv } from "@skale/integracoes";

const globals = globalThis as { skaleQueue?: Promise<OrderQueue> | undefined };

export function getOrderQueue(): Promise<OrderQueue> {
  const url = process.env.DATABASE_URL;
  if (!url) return Promise.reject(new Error("Defina DATABASE_URL (veja .env.example)"));
  globals.skaleQueue ??= createOrderQueue(url).catch((error: unknown) => {
    globals.skaleQueue = undefined;
    throw error;
  });
  return globals.skaleQueue;
}

async function sendEmail(db: Db, job: OrderJob, kind: "status" | "reminder") {
  const smtp = smtpConfigFromEnv(process.env);
  if (!smtp || job.to === "cart") return;
  const order = await getOrderById(db, job.orderId);
  if (!order?.customerEmail) return;
  // O lembrete só vale se o pedido continua esperando pagamento.
  if (kind === "reminder" && order.status !== "pending") return;
  const store = parseStoreConfig(await listStoreSettings(db), {
    STORE_NAME: process.env.STORE_NAME,
    STORE_DOMAIN: process.env.STORE_DOMAIN,
  });
  const link = store.domain && order.guestToken ? `https://${store.domain}/pedido/${order.guestToken}` : null;
  const email = buildOrderEmail(order, kind === "reminder" ? "reminder" : job.to, store, link);
  await createMailer(smtp).send({ to: order.customerEmail, ...email });
}

export async function startOrderWorkers() {
  const queue = await getOrderQueue();
  const db = createDb(process.env.DATABASE_URL!);
  await queue.work({
    email: (job) => sendEmail(db, job, "status"),
    reminder: (job) => sendEmail(db, job, "reminder"),
  });
}
