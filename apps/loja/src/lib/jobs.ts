/**
 * Fila de avisos e quem a processa. Sem "server-only": também é usada pelo
 * `instrumentation.ts`.
 */
import { buildAccountEmail, buildOrderEmail, parseStoreConfig } from "@skale/core";
import type { OrderHooks } from "@skale/db/orders";
import { createDb, type Db } from "@skale/db/client";
import { chargeMinutesFor, getOrderById } from "@skale/db/orders";
import { issueAccountLink } from "@skale/db/customers";
import { createOrderQueue, type AccountJob, type OrderJob, type OrderQueue } from "@skale/db/queue";
import { listStoreSettings } from "@skale/db/settings";
import { createGa4, createMailer, smtpConfigFromEnv } from "@skale/integracoes";
import { closeOpenCharges, expireUnpaidOrders, getMercadoPago } from "./charges";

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

const readStore = async (db: Db) =>
  parseStoreConfig(await listStoreSettings(db), {
    STORE_NAME: process.env.STORE_NAME,
    STORE_DOMAIN: process.env.STORE_DOMAIN,
  });

/** Compra paga no Google Analytics, só de quem aceitou a análise no fechamento. */
async function sendPurchase(db: Db, job: OrderJob) {
  const apiSecret = process.env.GA4_API_SECRET;
  if (!apiSecret) return;
  const order = await getOrderById(db, job.orderId);
  if (!order?.analyticsClientId) return;
  const { ga4Id } = (await readStore(db)).analytics;
  if (!ga4Id) return;
  await createGa4({ measurementId: ga4Id, apiSecret }).purchase({
    clientId: order.analyticsClientId,
    orderId: order.id,
    totalCents: order.totalCents,
    shippingCents: order.shippingCents,
    items: order.items.map((item) => ({
      sku: item.snapshot.sku,
      name: item.snapshot.productName,
      totalCents: item.totalCents,
    })),
  });
}

/** Conta de cliente: só existe com e-mail e domínio configurados, para o link chegar. */
export async function accountsAvailable(db: Db) {
  return !!smtpConfigFromEnv(process.env) && !!(await readStore(db)).domain;
}

async function sendAccountLink(db: Db, job: AccountJob) {
  const smtp = smtpConfigFromEnv(process.env);
  const store = await readStore(db);
  if (!smtp || !store.domain) return;
  const account = await issueAccountLink(db, job);
  if (!account) return;
  // O endereço vem sempre da configuração da loja, nunca do pedido de quem preencheu.
  const link = `https://${store.domain}/conta/senha/${account.token}`;
  await createMailer(smtp).send({ to: account.email, ...buildAccountEmail(account, store, link) });
}

async function sendEmail(db: Db, job: OrderJob, kind: "status" | "reminder") {
  const smtp = smtpConfigFromEnv(process.env);
  if (!smtp || job.to === "cart") return;
  const order = await getOrderById(db, job.orderId);
  if (!order?.customerEmail) return;
  // O lembrete só vale se o pedido continua esperando pagamento.
  if (kind === "reminder" && order.status !== "pending") return;
  const store = await readStore(db);
  const link = store.domain && order.guestToken ? `https://${store.domain}/pedido/${order.guestToken}` : null;
  const email = buildOrderEmail(order, kind === "reminder" ? "reminder" : job.to, store, link);
  await createMailer(smtp).send({ to: order.customerEmail, ...email });
}

/** Os mesmos efeitos de uma mudança de status feita por uma ação da loja. */
const queueHooks: OrderHooks = {
  onStatusChange: async (tx, change) => (await getOrderQueue()).onStatusChange(tx, change),
};

async function closeCharges(db: Db, job: OrderJob) {
  const gateway = getMercadoPago();
  if (gateway) await closeOpenCharges(db, gateway, job.orderId, queueHooks);
}

/** Cancela os pedidos que passaram do prazo configurado sem pagamento. */
export async function cancelUnpaidOrders(db: Db) {
  const store = await readStore(db);
  return expireUnpaidOrders(
    db,
    getMercadoPago(),
    { afterHours: store.cancelUnpaidAfterHours, chargeMinutes: chargeMinutesFor(store.reservationTtlMinutes) },
    queueHooks,
  );
}

export async function startOrderWorkers() {
  const queue = await getOrderQueue();
  const db = createDb(process.env.DATABASE_URL!);
  await queue.workAccountLinks((job) => sendAccountLink(db, job));
  await queue.work({
    email: (job) => sendEmail(db, job, "status"),
    reminder: (job) => sendEmail(db, job, "reminder"),
    purchase: (job) => sendPurchase(db, job),
    charges: (job) => closeCharges(db, job),
  });
}
