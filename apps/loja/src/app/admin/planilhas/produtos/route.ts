import { exportCatalog } from "@skale/db/import";
import { requireUser } from "@/lib/auth";
import { csvResponse } from "@/lib/csv-response";
import { getDb } from "@/lib/db";

export async function GET() {
  await requireUser("catalog");
  return csvResponse("produtos.csv", await exportCatalog(getDb()));
}
