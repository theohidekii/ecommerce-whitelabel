import { formatMoney } from "@skale/core";
import type { ProductCard } from "@skale/db/catalog";
import Link from "next/link";
import { ProductImage } from "./product-image";

export function ProductGrid({ products }: { products: ProductCard[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3">
      {products.map((product) => (
        <li key={product.id}>
          <Link href={`/produto/${product.slug}`} className="group block space-y-2">
            <ProductImage storageKey={product.coverKey} alt={product.coverAlt ?? product.name} />
            <p className="text-xs text-muted-foreground">{product.categoryName}</p>
            <h3 className="font-medium group-hover:underline">{product.name}</h3>
            <p>
              {product.compareAtPriceCents !== null && (
                <s className="mr-2 text-sm text-muted-foreground">{formatMoney(product.compareAtPriceCents)}</s>
              )}
              {product.variesByVariant && <span className="text-sm text-muted-foreground">a partir de </span>}
              <strong>{formatMoney(product.priceCents)}</strong>
              <span className="text-sm text-muted-foreground"> /{product.unitSymbol}</span>
            </p>
            {!product.inStock && <p className="text-sm text-muted-foreground">Indisponível no momento</p>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
