import { legalPages } from "@skale/core";
import { listCategories, listSitemapProducts } from "@skale/db/catalog";
import type { MetadataRoute } from "next";
import { baseUrl } from "@/lib/base-url";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = baseUrl(await getStoreConfig());
  if (!base) return [];
  const db = getDb();
  const [categories, products] = await Promise.all([listCategories(db), listSitemapProducts(db)]);
  return [
    { url: `${base}/` },
    { url: `${base}/produtos` },
    ...categories.map((category) => ({ url: `${base}/produtos?categoria=${category.slug}` })),
    ...products.map((product) => ({ url: `${base}/produto/${product.slug}`, lastModified: product.updatedAt })),
    ...Object.values(legalPages).map((page) => ({ url: `${base}${page.path}` })),
  ];
}
