import type { MetadataRoute } from "next";
import { baseUrl } from "@/lib/base-url";
import { getStoreConfig } from "@/lib/store-config";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const base = baseUrl(await getStoreConfig());
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Páginas de cada visitante e o painel: nada ali interessa a um buscador.
      disallow: ["/admin", "/conta", "/pedido", "/carrinho", "/checkout", "/entrar", "/api/"],
    },
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}
