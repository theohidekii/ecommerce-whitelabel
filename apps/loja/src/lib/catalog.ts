import "server-only";
import { publicImageUrl, sortParams, type CatalogQuery } from "@skale/core";
import { getProductBySlug } from "@skale/db/catalog";
import { cache } from "react";
import { getDb } from "./db";

export const imageUrl = (key: string | null) => publicImageUrl(process.env.R2_PUBLIC_URL, key);

/** Uma leitura por pedido, usada pelos metadados e pela página. */
export const getProduct = cache((slug: string) => getProductBySlug(getDb(), slug));

/** Endereço da listagem com os mesmos filtros em outra página. */
export function catalogHref(query: CatalogQuery, page: number) {
  const params = new URLSearchParams();
  if (query.search) params.set("busca", query.search);
  for (const slug of query.categories) params.append("categoria", slug);
  if (query.minPriceCents !== null) params.set("preco_min", (query.minPriceCents / 100).toFixed(2));
  if (query.maxPriceCents !== null) params.set("preco_max", (query.maxPriceCents / 100).toFixed(2));
  if (query.onSale) params.set("promocao", "1");
  if (query.inStock) params.set("estoque", "1");
  if (query.featured) params.set("destaque", "1");
  if (query.sort !== "name") params.set("ordem", sortParams[query.sort]);
  if (page > 1) params.set("pagina", String(page));
  const text = params.toString();
  return text ? `/produtos?${text}` : "/produtos";
}
