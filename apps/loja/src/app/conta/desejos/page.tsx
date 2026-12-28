import { listFavoriteProducts } from "@skale/db/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { ProductGrid } from "@/components/product-grid";
import { secondaryButton } from "@/components/ui";
import { requireCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { favoriteAction } from "./actions";

export const metadata: Metadata = { title: "Lista de desejos", robots: { index: false } };

export default async function Wishlist() {
  const customer = await requireCustomer();
  const products = await listFavoriteProducts(getDb(), customer.id);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Lista de desejos</h1>
      <p className="text-sm">
        <Link href="/conta" className="underline">
          Voltar para minha conta
        </Link>
      </p>
      {products.length === 0 ? (
        <p>
          Sua lista está vazia.{" "}
          <Link href="/produtos" className="underline">
            Ver produtos
          </Link>
        </p>
      ) : (
        <ProductGrid
          products={products}
          action={(product) => (
            <ActionForm action={favoriteAction}>
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="intent" value="remove" />
              <button type="submit" className={secondaryButton} aria-label={`Remover ${product.name} da lista`}>
                Remover
              </button>
            </ActionForm>
          )}
        />
      )}
    </div>
  );
}
