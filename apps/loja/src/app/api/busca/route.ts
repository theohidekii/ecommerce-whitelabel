import { formatMoney } from "@skale/core";
import { suggestProducts } from "@skale/db/catalog";
import { getDb } from "@/lib/db";
import { allowVisitor } from "@/lib/rate-limit";

/** Sugestões da caixa de busca. Só dados que a vitrine já mostra. */
export async function GET(request: Request) {
  if (!(await allowVisitor("suggest", 120, 1))) return new Response(null, { status: 429 });
  const text = new URL(request.url).searchParams.get("q") ?? "";
  const found = await suggestProducts(getDb(), text);
  return Response.json(
    found.map((product) => ({ slug: product.slug, name: product.name, price: formatMoney(product.priceCents) })),
  );
}
