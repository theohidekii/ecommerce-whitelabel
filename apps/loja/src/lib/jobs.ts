/**
 * Fila de avisos e quem a processa. Sem "server-only": também é usada pelo
 * `instrumentation.ts`.
 */
import {
  buildAccountEmail,
  buildOrderEmail,
  buildOrderLinksEmail,
  buildReturnEmail,
  buildStockEmail,
  parseStoreConfig,
} from "@skale/core";
import { applyTracking, claimOrderLinks, getReturn, listOpenShipments } from "@skale/db/aftersales";
import { claimStockAlerts } from "@skale/db/alerts";
import type { OrderHooks } from "@skale/db/orders";
import { createDb, type Db } from "@skale/db/client";
import { chargeMinutesFor, getOrderById } from "@skale/db/orders";
import { issueAccountLink } from "@skale/db/customers";
import { createOrderQueue, type AccountJob, type OrderJob, type OrderQueue, type ShopMailJob, type StockJob } from "@skale/db/queue";
import { listStoreSettings } from "@skale/db/settings";
import { createGa4, createMailer, createMelhorEnvioShipments, smtpConfigFromEnv } from "@skale/integracoes";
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

/** Enfileira os avisos de produtos que voltaram. Só quando há como enviar. */
export async function queueStockAlerts(db: Db) {
  if (!(await accountsAvailable(db))) return;
  const queue = await getOrderQueue();
  await claimStockAlerts(db, (tx, alert) => queue.sendStockAlert(tx, alert));
}

async function sendStockEmail(db: Db, job: StockJob) {
  const smtp = smtpConfigFromEnv(process.env);
  const store = await readStore(db);
  if (!smtp || !store.domain) return;
  const link = `https://${store.domain}/produto/${job.slug}?variante=${job.variantId}`;
  await createMailer(smtp).send({ to: job.email, ...buildStockEmail({ name: job.productName }, store, link) });
}

async function sendShopEmail(db: Db, job: ShopMailJob) {
  const smtp = smtpConfigFromEnv(process.env);
  const store = await readStore(db);
  if (!smtp || !store.domain) return;
  const link = (token: string | null) => `https://${store.domain}/pedido/${token}`;
  if (job.kind === "links") {
    const found = await claimOrderLinks(db, job.email);
    if (found.length === 0) return;
    const orders = found.map((order) => ({ id: order.id, link: link(order.token) }));
    await createMailer(smtp).send({ to: job.email, ...buildOrderLinksEmail(orders, store) });
    return;
  }
  const found = await getReturn(db, job.returnId);
  if (!found?.email) return;
  const email = buildReturnEmail(found.request, store, link(found.token));
  await createMailer(smtp).send({ to: found.email, ...email });
}

export async function getShipmentClient(db: Db) {
  const token = process.env.MELHORENVIO_TOKEN;
  if (!token) return null;
  const store = await readStore(db);
  return createMelhorEnvioShipments({
    token,
    userAgent: `${store.name} (${store.contact.email ?? "sem e-mail"})`.replace(/[^\x20-\x7e]/g, ""),
    baseUrl: process.env.MELHORENVIO_BASE_URL,
  });
}

/** Pergunta à transportadora pelos envios abertos e leva os pedidos adiante. */
export async function syncShipments(db: Db) {
  const client = await getShipmentClient(db);
  const open = client ? await listOpenShipments(db) : [];
  if (!client || open.length === 0) return;
  const found = await client.tracking(open.map((shipment) => shipment.providerId!));
  for (const shipment of open) {
    const info = found[shipment.providerId!];
    if (!info) continue;
    await applyTracking(db, shipment, info, queueHooks).catch((error: unknown) =>
      console.error(`Falha ao atualizar o envio do pedido ${shipment.orderId}`, error),
    );
  }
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
  await queue.workShopMail((job) => sendShopEmail(db, job));
  await queue.workStockAlerts((job) => sendStockEmail(db, job));
  await queue.workAccountLinks((job) => sendAccountLink(db, job));
  await queue.work({
    email: (job) => sendEmail(db, job, "status"),
    reminder: (job) => sendEmail(db, job, "reminder"),
    purchase: (job) => sendPurchase(db, job),
    charges: (job) => closeCharges(db, job),
  });
}
