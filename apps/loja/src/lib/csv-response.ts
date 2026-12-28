import { toCsv } from "@skale/core";

export const csvResponse = (name: string, rows: string[][]) =>
  new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
