import { todayIn } from "@skale/core";
import { STORE_TIME_ZONE } from "@skale/db/cart";
import { exportOrders } from "@skale/db/reports";
import { requireUser } from "@/lib/auth";
import { csvResponse } from "@/lib/csv-response";
import { getDb } from "@/lib/db";
import { readPeriod } from "@/lib/period";

/** Tem dados pessoais: só administradores, e cada download fica registrado. */
export async function GET(request: Request) {
  const user = await requireUser("settings");
  const query = new URL(request.url).searchParams;
  const { from, to } = readPeriod(
    { de: query.get("de") ?? undefined, ate: query.get("ate") ?? undefined },
    todayIn(STORE_TIME_ZONE),
  );
  return csvResponse(`pedidos-${from}-a-${to}.csv`, await exportOrders(getDb(), from, to, user.id));
}
