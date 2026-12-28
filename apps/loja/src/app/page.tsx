import { listCategories, listShowcase } from "@skale/db/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { ProductGrid } from "@/components/product-grid";
import { baseUrl } from "@/lib/base-url";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";

export async function generateMetadata(): Promise<Metadata> {
  const store = await getStoreConfig();
  const base = baseUrl(store);
  const image = store.banners[0]?.image ?? store.logoUrl;
  return {
    ...(store.footerText ? { description: store.footerText.slice(0, 160) } : {}),
    ...(base ? { alternates: { canonical: base } } : {}),
    openGraph: { title: store.name, type: "website", ...(image ? { images: [image] } : {}) },
  };
}

export default async function HomePage() {
  const store = await getStoreConfig();
  const db = getDb();
  const [categories, showcases] = await Promise.all([
    listCategories(db),
    Promise.all(store.showcases.map(async (showcase) => ({ ...showcase, products: await listShowcase(db, showcase) }))),
  ]);
  const filled = showcases.filter((showcase) => showcase.products.length > 0);

  return (
    <div className="space-y-10">
      <h1 className={store.banners.length > 0 ? "sr-only" : "text-3xl font-semibold text-balance"}>{store.name}</h1>

      {store.banners.length > 0 && (
        // Faixa rolável: funciona com toque e teclado, sem troca automática.
        <ul className="flex snap-x snap-mandatory gap-4 overflow-x-auto">
          {store.banners.map((banner, index) => (
            <li key={index} className="w-full shrink-0 snap-center">
              <Link href={banner.link} className="relative block overflow-hidden rounded-lg">
                <img src={banner.image} alt="" className="aspect-[16/9] w-full object-cover md:aspect-[3/1]" />
                <span className="absolute inset-x-0 bottom-0 block space-y-1 bg-black/60 p-4 text-white">
                  <span className="block text-xl font-semibold">{banner.title}</span>
                  {banner.text && <span className="block text-sm">{banner.text}</span>}
                  {banner.button && <span className="inline-block underline">{banner.button}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {categories.length > 0 && (
        <nav aria-label="Categorias" className="flex flex-wrap gap-2">
          {categories.map((category) => (
            <Link
              key={category.slug}
              href={`/produtos?categoria=${category.slug}`}
              className="rounded-md border border-border px-4 py-2 hover:bg-muted"
            >
              {category.name}
            </Link>
          ))}
        </nav>
      )}

      {filled.map((showcase, index) => (
        <section key={index} className="space-y-4">
          <h2 className="text-xl font-semibold">{showcase.title}</h2>
          <ProductGrid products={showcase.products} />
        </section>
      ))}

      {filled.length > 0 ? (
        <Link href="/produtos" className="inline-block rounded-md bg-primary px-4 py-2 text-primary-foreground">
          Ver todos os produtos
        </Link>
      ) : (
        <p className="text-muted-foreground">Ainda não há produtos cadastrados.</p>
      )}

      {store.shippingPolicyText && (
        <section className="max-w-prose space-y-2">
          <h2 className="text-xl font-semibold">Entrega</h2>
          <p className="whitespace-pre-line text-muted-foreground">{store.shippingPolicyText}</p>
        </section>
      )}
    </div>
  );
}
