/**
 * Fila (pg-boss) dos avisos de pedido. O trabalho é gravado na mesma transação
 * da mudança de status: ou os dois acontecem, ou nenhum.
 */
import { jobsForChange, type NotificationJob, type OrderStatus } from "@skale/core";
import { sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import type { Transaction } from "./cart";

export type OrderJob = { orderId: number; from: OrderStatus; to: OrderStatus };
/** Pedido de link de senha. O link só é criado por quem envia: nunca fica na fila. */
export type AccountJob = { email: string; name?: string | undefined };
const ACCOUNT_QUEUE = "account.link";
const STOCK_QUEUE = "stock.alert";
const SHOP_QUEUE = "shop.mail";
/** E-mails de pós-venda. O conteúdo é lido na hora do envio. */
export type ShopMailJob = { kind: "links"; email: string } | { kind: "return"; returnId: number };
export type StockJob = { email: string; productName: string; slug: string; variantId: number };
type Change = OrderJob & { repeated?: boolean | undefined };

const queueName: Record<NotificationJob, string> = {
  email: "order.email",
  reminder: "order.reminder",
  purchase: "order.purchase",
  charges: "order.charges",
};

/** Pedido ainda sem pagamento depois disto recebe um lembrete. */
const REMIND_AFTER_SECONDS = 30 * 60;

/** Faz o pg-boss gravar pela transação do Drizzle. */
const inTransaction = (tx: Transaction) => ({
  async executeSql(text: string, values: unknown[] = []) {
    const parts = text.split(/\$(\d+)/);
    const query = sql.join(
      parts.map((part, index) => (index % 2 ? sql`${sql.param(values[Number(part) - 1])}` : sql.raw(part))),
      sql.raw(""),
    );
    return tx.execute(query);
  },
});

export async function createOrderQueue(connectionString: string) {
  // O schema já vem do setup.sql.
  const boss = new PgBoss({ connectionString, migrate: false, createSchema: false });
  boss.on("error", (error) => console.error("Fila de avisos", error));
  await boss.start();
  for (const name of [...Object.values(queueName), ACCOUNT_QUEUE, STOCK_QUEUE, SHOP_QUEUE]) {
    await boss.createQueue(name);
  }

  return {
    async onStatusChange(tx: Transaction, change: Change) {
      for (const job of jobsForChange(change.from, change.to, change.repeated)) {
        await boss.send(
          queueName[job],
          { orderId: change.orderId, from: change.from, to: change.to },
          {
            db: inTransaction(tx),
            retryLimit: 8,
            retryDelay: 30,
            retryBackoff: true,
            ...(job === "reminder" ? { startAfter: REMIND_AFTER_SECONDS } : {}),
          },
        );
      }
    },

    async work(
      handlers: Record<NotificationJob, (job: OrderJob) => Promise<void>>,
      options: { pollingIntervalSeconds?: number; retryDelaySeconds?: number } = {},
    ) {
      if (options.retryDelaySeconds !== undefined) {
        for (const name of Object.values(queueName)) {
          await boss.getDb().executeSql(
            "UPDATE pgboss.job SET retry_delay = $2, retry_backoff = false WHERE name = $1",
            [name, options.retryDelaySeconds],
          );
        }
      }
      for (const job of Object.keys(queueName) as NotificationJob[]) {
        await boss.work<OrderJob>(
          queueName[job],
          { pollingIntervalSeconds: options.pollingIntervalSeconds ?? 2 },
          async (batch) => {
            for (const { data } of batch) await handlers[job](data);
          },
        );
      }
    },

    /** Responder igual exista ou não a conta: a procura acontece depois, na fila. */
    async requestAccountLink(job: AccountJob) {
      await boss.send(ACCOUNT_QUEUE, job, { retryLimit: 2, retryDelay: 60 });
    },

    async workAccountLinks(handler: (job: AccountJob) => Promise<void>, pollingIntervalSeconds = 2) {
      await boss.work<AccountJob>(ACCOUNT_QUEUE, { pollingIntervalSeconds }, async (batch) => {
        for (const { data } of batch) await handler(data);
      });
    },

    async sendStockAlert(tx: Transaction, job: StockJob) {
      await boss.send(STOCK_QUEUE, job, { db: inTransaction(tx), retryLimit: 5, retryDelay: 60, retryBackoff: true });
    },

    async workStockAlerts(handler: (job: StockJob) => Promise<void>, pollingIntervalSeconds = 2) {
      await boss.work<StockJob>(STOCK_QUEUE, { pollingIntervalSeconds }, async (batch) => {
        for (const { data } of batch) await handler(data);
      });
    },

    /** Com `tx`, o e-mail só existe se a mudança for gravada. */
    async sendShopMail(job: ShopMailJob, tx?: Transaction) {
      await boss.send(SHOP_QUEUE, job, {
        ...(tx ? { db: inTransaction(tx) } : {}),
        retryLimit: 3,
        retryDelay: 60,
        retryBackoff: true,
      });
    },

    async workShopMail(handler: (job: ShopMailJob) => Promise<void>, pollingIntervalSeconds = 2) {
      await boss.work<ShopMailJob>(SHOP_QUEUE, { pollingIntervalSeconds }, async (batch) => {
        for (const { data } of batch) await handler(data);
      });
    },

    stop: () => boss.stop(),
  };
}

export type OrderQueue = Awaited<ReturnType<typeof createOrderQueue>>;
