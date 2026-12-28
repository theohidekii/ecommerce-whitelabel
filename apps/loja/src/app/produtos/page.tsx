import { catalogSorts, parseCatalogQuery, sortParams, type CatalogSort, type SearchParams } from "@skale/core";
import { listCategories, searchProducts } from "@skale/db/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { ProductGrid } from "@/components/product-grid";
import { catalogHref } from "@/lib/catalog";
import { getDb } from "@/lib/db";

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  const query = parseCatalogQuery(await searchParams);
  // Resultado de busca ou filtro não vai para o índice; a listagem e as categorias vão.
  const filtered =
    !!query.search || query.minPriceCents !== null || query.maxPriceCents !== null || query.onSale || query.inStock ||
    query.featured || query.sort !== "name" || query.page > 1 || query.categories.length > 1;
  return { title: "Produtos", ...(filtered ? { robots: { index: false, follow: true } } : {}) };
}

const sortLabels: Record<CatalogSort, string> = {
  name: "Nome",
  price_asc: "Menor preço",
  price_desc: "Maior preço",
  featured: "Destaques",
  newest: "Novidades",
  sale: "Promoções",
};

const field = "w-full rounded-md border border-border bg-background px-3 py-2";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = parseCatalogQuery(await searchParams);
  const db = getDb();
  const [categories, result] = await Promise.all([listCategories(db), searchProducts(db, query)]);

  const priceValue = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));
  const toggles = [
    { name: "promocao", label: "Em promoção", checked: query.onSale },
    { name: "estoque", label: "Disponíveis", checked: query.inStock },
    { name: "destaque", label: "Destaques", checked: query.featured },
  ];

  return (
    <div className="grid gap-8 md:grid-cols-[16rem_1fr]">
      {/* Formulário GET: os filtros ficam no endereço e funcionam sem JavaScript. */}
      <div key={catalogHref(query, 1)} className="self-start">
        {/* No celular os filtros começam recolhidos, para os produtos aparecerem primeiro. */}
        <input type="checkbox" id="mostrar-filtros" className="peer sr-only md:hidden" />
        <label
          htmlFor="mostrar-filtros"
          className="inline-block cursor-pointer rounded-md border border-border px-4 py-2 peer-focus-visible:outline-2 md:hidden"
        >
          Filtros
        </label>
        <form action="/produtos" className="mt-5 hidden space-y-5 peer-checked:block md:mt-0 md:block">
          <label className="block space-y-1">
            <span className="text-sm font-medium">Buscar</span>
            <input type="search" name="busca" defaultValue={query.search ?? ""} maxLength={100} className={field} />
          </label>

          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Categorias</legend>
            {categories.map((category) => (
              <label key={category.slug} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="categoria"
                  value={category.slug}
                  defaultChecked={query.categories.includes(category.slug)}
                />
                {category.name}
                <span className="text-sm text-muted-foreground">({category.productCount})</span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium">Preço (R$)</legend>
            <div className="mt-1 flex gap-2">
              <input
                type="number"
                name="preco_min"
                min="0"
                step="0.01"
                placeholder="Mínimo"
                aria-label="Preço mínimo"
                defaultValue={priceValue(query.minPriceCents)}
                className={field}
              />
              <input
                type="number"
                name="preco_max"
                min="0"
                step="0.01"
                placeholder="Máximo"
                aria-label="Preço máximo"
                defaultValue={priceValue(query.maxPriceCents)}
                className={field}
              />
            </div>
          </fieldset>

          <div className="space-y-1">
            {toggles.map((toggle) => (
              <label key={toggle.name} className="flex items-center gap-2">
                <input type="checkbox" name={toggle.name} value="1" defaultChecked={toggle.checked} />
                {toggle.label}
              </label>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-sm font-medium">Ordenar por</span>
            <select name="ordem" defaultValue={sortParams[query.sort]} className={field}>
              {catalogSorts.map((sort) => (
                <option key={sort} value={sortParams[sort]}>
                  {sortLabels[sort]}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-4">
            <button type="submit" className="rounded-md bg-primary px-4 py-2 text-primary-foreground">
              Filtrar
            </button>
            <Link href="/produtos" className="text-sm underline">
              Limpar
            </Link>
          </div>
        </form>
      </div>

      <div className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold">Produtos</h1>
          <p className="text-sm text-muted-foreground">
            {result.total === 1 ? "1 produto" : `${result.total} produtos`}
          </p>
        </div>

        {result.items.length > 0 ? (
          <ProductGrid products={result.items} />
        ) : (
          <p className="text-muted-foreground">Nenhum produto encontrado com esses filtros.</p>
        )}

        {result.pageCount > 1 && (
          <nav aria-label="Páginas" className="flex items-center justify-center gap-4">
            {result.page > 1 && (
              <Link href={catalogHref(query, result.page - 1)} className="underline">
                Anterior
              </Link>
            )}
            <span className="text-sm">
              Página {result.page} de {result.pageCount}
            </span>
            {result.page < result.pageCount && (
              <Link href={catalogHref(query, result.page + 1)} className="underline">
                Próxima
              </Link>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
