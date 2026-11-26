import { listCategories, listFeaturedProducts } from "@skale/db/catalog";
import Link from "next/link";
import { ProductGrid } from "@/components/product-grid";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";

export default async function HomePage() {
  const store = await getStoreConfig();
  const db = getDb();
  const [categories, products] = await Promise.all([listCategories(db), listFeaturedProducts(db, store.cut, 3)]);

  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-semibold text-balance">{store.name}</h1>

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

      {products.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">Destaques</h2>
          <ProductGrid products={products} />
          <Link href="/produtos" className="inline-block rounded-md bg-primary px-4 py-2 text-primary-foreground">
            Ver todos os produtos
          </Link>
        </section>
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
