import {
  formatMoney,
  formatQuantity,
  inheritSpecs,
  inheritText,
  installmentOffer,
  isAvailable,
  productJsonLd,
  safeJsonLd,
  variantPriceCents,
  type SearchParams,
} from "@skale/core";
import { listProductReviews } from "@skale/db/aftersales";
import { listRelatedProducts } from "@skale/db/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { ProductGrid } from "@/components/product-grid";
import { ProductImage } from "@/components/product-image";
import { Reviews, Stars } from "@/components/reviews";
import { ShippingEstimate } from "@/components/shipping-estimate";
import { Track } from "@/components/track";
import { WishButton } from "@/components/wish-button";
import { field, primaryButton } from "@/components/ui";
import { baseUrl } from "@/lib/base-url";
import { getProduct, imageUrl } from "@/lib/catalog";
import { getDb } from "@/lib/db";
import { accountsEnabled } from "@/lib/customer";
import { getStoreConfig } from "@/lib/store-config";
import { addItemAction } from "../../carrinho/actions";
import { quoteProductAction, stockAlertAction } from "../actions";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  if (!product) return {};
  const description = inheritText(product.shortDescription, product.description)?.slice(0, 160);
  const base = baseUrl(await getStoreConfig());
  const cover = imageUrl((product.images.find((image) => image.isCover) ?? product.images[0])?.storageKey ?? null);
  return {
    title: product.name,
    ...(description ? { description } : {}),
    // Variantes e fotos são a mesma página para o buscador.
    ...(base ? { alternates: { canonical: `${base}/produto/${product.slug}` } } : {}),
    openGraph: {
      title: product.name,
      type: "website",
      ...(description ? { description } : {}),
      ...(cover ? { images: [cover] } : {}),
    },
  };
}

const chip = "rounded-md border px-3 py-2 text-sm";

export default async function ProductPage({ params, searchParams }: Props) {
  const product = await getProduct((await params).slug);
  if (!product) notFound();
  const query = await searchParams;

  const unit = { symbol: product.unitSymbol, scale: product.unitScale };
  const quantity = (value: number) => formatQuantity(value, unit);
  const available = (stock: { available: number; largestLot: number }) => isAvailable(stock, product);
  // Só mostra a regra quando ela restringe algo além do menor valor possível.
  const hasRules = product.minQuantity > 1 || product.quantityStep > 1;
  const variant =
    product.variants.find((v) => String(v.id) === query.variante) ??
    product.variants.find(available) ??
    product.variants[0]!;

  // Fotos ligadas à variante; sem ligação, todas as do produto.
  const linked = product.images.filter((image) => variant.imageIds.includes(image.id));
  const images = linked.length > 0 ? linked : product.images;
  const photo =
    images.find((image) => String(image.id) === query.foto) ?? images.find((image) => image.isCover) ?? images[0];

  const price = variantPriceCents(variant, product);
  const compareAt = product.compareAtPriceCents;
  const description = inheritText(variant.description, product.description);
  const attributes = [
    ["Marca", product.brand],
    ["Código", variant.sku],
    ...Object.entries(inheritSpecs(variant.specs, product.specs)),
  ].filter((row): row is [string, string] => typeof row[1] === "string" && row[1] !== "");

  const related = await listRelatedProducts(getDb(), product);
  const store = await getStoreConfig();
  const reviews = await listProductReviews(getDb(), product.id);
  const base = baseUrl(store);
  const cardCents = price + Math.round((price * store.pricing.cardSurchargeBps) / 10_000);
  const installments = installmentOffer(cardCents, store.installments);
  const jsonLd = productJsonLd({
    name: product.name,
    description,
    sku: variant.sku,
    brand: product.brand,
    url: base ? `${base}/produto/${product.slug}` : null,
    images: images.flatMap((image) => imageUrl(image.storageKey) ?? []),
    priceCents: price,
    inStock: available(variant),
    rating: reviews.total > 0 ? { average: reviews.average, total: reviews.total } : null,
  });
  const minimum = quantity(product.minQuantity).replace(` ${product.unitSymbol}`, "").replaceAll(".", "");
  const href = (variantId: number, imageId?: number) =>
    `/produto/${product.slug}?variante=${variantId}${imageId ? `&foto=${imageId}` : ""}`;

  return (
    <div className="space-y-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <Track name="view_item" lines={[{ sku: variant.sku, name: product.name, totalCents: price }]} />
      <nav aria-label="Caminho" className="text-sm text-muted-foreground">
        <Link href="/produtos" className="hover:underline">
          Produtos
        </Link>
        {" / "}
        <Link href={`/produtos?categoria=${product.category.slug}`} className="hover:underline">
          {product.category.name}
        </Link>
      </nav>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-3">
          <ProductImage storageKey={photo?.storageKey ?? null} alt={photo?.altText ?? product.name} />
          {images.length > 1 && (
            <ul className="grid grid-cols-5 gap-2">
              {images.map((image, index) => (
                <li key={image.id}>
                  <Link
                    href={href(variant.id, image.id)}
                    scroll={false}
                    aria-current={image.id === photo?.id}
                    className="block rounded-md border-2 border-transparent aria-[current=true]:border-primary"
                  >
                    <ProductImage storageKey={image.storageKey} alt={image.altText ?? `Foto ${index + 1}`} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold text-balance">{product.name}</h1>
            {product.shortDescription && <p className="text-muted-foreground">{product.shortDescription}</p>}
            {reviews.total > 0 && (
              <p className="text-sm">
                <Stars value={reviews.average} />{" "}
                <a href="#avaliacoes" className="underline">
                  {reviews.total === 1 ? "1 avaliação" : `${reviews.total} avaliações`}
                </a>
              </p>
            )}
          </div>

          <p>
            {compareAt !== null && compareAt > price && (
              <s className="mr-3 text-muted-foreground">{formatMoney(compareAt)}</s>
            )}
            <strong className="text-3xl">{formatMoney(price)}</strong>
            <span className="text-muted-foreground"> por {product.unitSymbol}</span>
            {installments && (
              <span className="block text-sm text-muted-foreground">
                no cartão em até {installments.count}x de {formatMoney(installments.cents)} sem juros, por {product.unitSymbol}
              </span>
            )}
          </p>

          {product.options.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-medium">{product.options.map((option) => option.name).join(" / ")}</h2>
              <ul className="flex flex-wrap gap-2">
                {product.variants.map((option) => (
                  <li key={option.id}>
                    <Link
                      href={href(option.id)}
                      scroll={false}
                      aria-current={option.id === variant.id}
                      className={`${chip} block border-border aria-[current=true]:border-primary aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground ${available(option) ? "" : "line-through opacity-60"}`}
                    >
                      {product.options.map((group) => option.optionValues[group.name]).join(" / ") || option.sku}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1 rounded-md bg-muted p-4 text-sm">
            {available(variant) ? (
              <>
                <p className="font-medium">Disponível: {quantity(variant.available)}</p>
                {product.singleLot && <p>Máximo em uma peça: {quantity(variant.largestLot)}</p>}
              </>
            ) : (
              <p className="font-medium">Indisponível no momento</p>
            )}
            {hasRules && (
              <p>
                Pedido mínimo de {quantity(product.minQuantity)}, em passos de {quantity(product.quantityStep)}.
              </p>
            )}
          </div>

          {available(variant) && (
            <ActionForm key={variant.id} action={addItemAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="variantId" value={variant.id} />
              <input type="hidden" name="scale" value={product.unitScale} />
              <label className="space-y-1">
                <span className="block text-sm font-medium">Quantidade ({product.unitSymbol})</span>
                <input
                  name="quantity"
                  inputMode="decimal"
                  required
                  defaultValue={quantity(product.minQuantity).replace(` ${product.unitSymbol}`, "").replaceAll(".", "")}
                  className={`${field} w-32!`}
                />
              </label>
              <button type="submit" className={primaryButton}>
                Adicionar ao carrinho
              </button>
            </ActionForm>
          )}

          {!available(variant) && accountsEnabled(store) && (
            <ActionForm
              key={`aviso-${variant.id}`}
              action={stockAlertAction}
              turnstileSiteKey={process.env.TURNSTILE_SITE_KEY}
              className="flex flex-wrap items-end gap-3"
            >
              <input type="hidden" name="variantId" value={variant.id} />
              <label className="space-y-1">
                <span className="block text-sm font-medium">Avise-me quando chegar</span>
                <input name="email" type="email" autoComplete="email" required placeholder="Seu e-mail" className={field} />
              </label>
              <button type="submit" className={primaryButton}>
                Avisar
              </button>
              <p className="w-full text-xs text-muted-foreground">
                Usamos o e-mail só para este aviso. Veja a{" "}
                <Link href="/privacidade" className="underline">
                  Política de privacidade
                </Link>
                .
              </p>
            </ActionForm>
          )}

          <ShippingEstimate key={variant.id} quote={quoteProductAction.bind(null, product.slug, variant.id, minimum)} />

          <WishButton productId={product.id} slug={product.slug} />

          <dl className="divide-y divide-border border-y border-border text-sm">
            {attributes.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {description && (
        <section className="max-w-prose space-y-2">
          <h2 className="text-xl font-semibold">Descrição</h2>
          {/* Texto puro: HTML vindo do banco não é interpretado. */}
          <p className="whitespace-pre-line">{description}</p>
        </section>
      )}

      <Reviews {...reviews} />

      {related.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">Da mesma categoria</h2>
          <ProductGrid products={related} />
        </section>
      )}
    </div>
  );
}
