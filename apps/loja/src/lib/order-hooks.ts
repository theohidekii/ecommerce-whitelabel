import "server-only";
import type { OrderHooks } from "@skale/db/orders";
import { getOrderQueue } from "./jobs";

/** Efeitos de cada mudança de status, na mesma transação. (A fila tem os mesmos em `jobs.ts`.) */
export const orderHooks: OrderHooks = {
  onStatusChange: async (tx, change) => (await getOrderQueue()).onStatusChange(tx, change),
};
