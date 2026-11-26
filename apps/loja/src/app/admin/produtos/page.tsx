import { formatMoney, formatQuantity } from "@skale/core";
import { listAdminProducts } from "@skale/db/admin";
import Link from "next/link";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export default async function AdminProducts({ searchParams }: { searchParams: Promise<{ busca?: string }> }) {
  await requireUser("catalog");
  const search = String((await searchParams).busca ?? "");
  const products = await listAdminProducts(getDb(), { search });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Produtos</h1>
        <Link href="/admin/produtos/novo" className={primaryButton}>
          Novo produto
        </Link>
      </div>
      <form className="flex max-w-md gap-2">
        <input type="search" name="busca" defaultValue={search} placeholder="Nome ou SKU" aria-label="Buscar" className={field} />
        <button type="submit" className={secondaryButton}>
          Buscar
        </button>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border">
            <tr>
              <th className="py-2 pr-4">Produto</th>
              <th className="py-2 pr-4">Categoria</th>
              <th className="py-2 pr-4">Preço</th>
              <th className="py-2 pr-4">Disponível</th>
              <th className="py-2">Situação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {products.map((product) => (
              <tr key={product.id}>
                <td className="py-2 pr-4">
                  <Link href={`/admin/produtos/${product.id}`} className="font-medium underline">
                    {product.name}
                  </Link>
                </td>
                <td className="py-2 pr-4">{product.categoryName}</td>
                <td className="py-2 pr-4">
                  {formatMoney(product.priceCents)} /{product.unitSymbol}
                </td>
                <td className="py-2 pr-4">
                  {formatQuantity(product.available ?? 0, { symbol: product.unitSymbol, scale: product.unitScale })}
                </td>
                <td className="py-2">{product.active ? (product.featured ? "Destaque" : "À venda") : "Oculto"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {products.length === 0 && <p className="text-muted-foreground">Nenhum produto.</p>}
    </div>
  );
}
