import { listStoreSettings } from "@skale/db/settings";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Para o servidor saber se a loja está no ar e enxerga o banco. */
export async function GET() {
  try {
    await listStoreSettings(getDb());
    return Response.json({ ok: true });
  } catch (error) {
    // O detalhe fica no log: a resposta é pública.
    console.error("Verificação de saúde falhou", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
