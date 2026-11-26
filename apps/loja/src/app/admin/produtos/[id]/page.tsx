import { formatQuantity } from "@skale/core";
import { getAdminProduct, listAllCategories } from "@skale/db/admin";
import { listStock } from "@skale/db/stock";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Area, Check, Field, moneyValue } from "@/components/inputs";
import { ProductImage } from "@/components/product-image";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  adjustStockAction,
  imageAction,
  receiveStockAction,
  saveVariantAction,
  toggleLotAction,
  updateProductAction,
  uploadImageAction,
} from "../actions";
import { ProductFields } from "../product-fields";

export default async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("catalog");
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) notFound();
  const db = getDb();
  const [product, categories] = await Promise.all([getAdminProduct(db, id), listAllCategories(db)]);
  if (!product) notFound();
  const lots = (await Promise.all(product.variants.map((variant) => listStock(db, variant.sku)))).flat();
  const unit = { symbol: product.unitSymbol, scale: product.unitScale };
  const hidden = <input type="hidden" name="productId" value={product.id} />;

  return (
    <div className="max-w-3xl space-y-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{product.name}</h1>
        <Link href={`/produto/${product.slug}`} className="text-sm underline">
          Ver na loja
        </Link>
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Dados (unidade: {product.unitSymbol})</h2>
        <ActionForm action={updateProductAction} className="space-y-5">
          {hidden}
          <ProductFields categories={categories} product={product} defaults={product} />
          <button type="submit" className={primaryButton}>
            Salvar
          </button>
        </ActionForm>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Variantes</h2>
        {[...product.variants, null].map((variant) => (
          <details key={variant?.id ?? "new"} className="rounded-md border border-border p-3">
            <summary className="cursor-pointer font-medium">
              {variant
                ? `${variant.sku}${Object.values(variant.optionValues).length ? ` · ${Object.values(variant.optionValues).join(" / ")}` : ""}${variant.active ? "" : " (oculta)"}`
                : "Nova variante"}
            </summary>
            <ActionForm action={saveVariantAction} className="mt-3 space-y-3">
              {hidden}
              <input type="hidden" name="variantId" value={variant?.id ?? ""} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="SKU" name="sku" required maxLength={60} defaultValue={variant?.sku} />
                <Field label="Preço próprio (R$)" name="price" inputMode="decimal" defaultValue={moneyValue(variant?.priceCents ?? null)} hint="Vazio: usa o do produto." />
              </div>
              <Area
                label="Opções"
                name="options"
                rows={2}
                hint="Ex.: Cor: Azul"
                defaultValue={Object.entries(variant?.optionValues ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n")}
              />
              <Check label="À venda" name="active" defaultChecked={variant?.active ?? true} />
              <button type="submit" className={secondaryButton}>
                {variant ? "Salvar variante" : "Incluir variante"}
              </button>
            </ActionForm>
          </details>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Estoque</h2>
        <ActionForm action={receiveStockAction} className="grid items-end gap-3 sm:grid-cols-5">
          {hidden}
          <label className="block space-y-1">
            <span className="text-sm font-medium">Variante</span>
            <select name="sku" className={field}>
              {product.variants.map((variant) => (
                <option key={variant.id}>{variant.sku}</option>
              ))}
            </select>
          </label>
          <Field label={`Quantidade (${product.unitSymbol})`} name="quantity" required inputMode="decimal" />
          <Field label="Código do lote" name="code" placeholder="automático" />
          <Field label="Lote do fornecedor" name="lotCode" />
          <button type="submit" className={primaryButton}>
            Dar entrada
          </button>
        </ActionForm>

        {lots.length === 0 && <p className="text-sm text-muted-foreground">Nenhum lote.</p>}
        {lots.map((lot) => (
          <details key={lot.code} className="rounded-md border border-border p-3 text-sm">
            <summary className="cursor-pointer">
              <strong>{lot.code}</strong> · {lot.sku} · saldo {formatQuantity(lot.balance, unit)}, reservado{" "}
              {formatQuantity(lot.reserved, unit)}
              {!lot.sellable && " · bloqueado"}
            </summary>
            <div className="mt-3 space-y-3">
              <ActionForm action={adjustStockAction} className="grid items-end gap-3 sm:grid-cols-4">
                <input type="hidden" name="code" value={lot.code} />
                <label className="block space-y-1">
                  <span className="text-sm font-medium">Lançamento</span>
                  <select name="kind" className={field}>
                    <option value="loss">Perda</option>
                    <option value="decrease">Ajuste para menos</option>
                    <option value="increase">Ajuste para mais</option>
                  </select>
                </label>
                <Field label="Quantidade" name="quantity" required inputMode="decimal" />
                <Field label="Motivo" name="reason" required />
                <button type="submit" className={secondaryButton}>
                  Lançar
                </button>
              </ActionForm>
              <ActionForm action={toggleLotAction}>
                <input type="hidden" name="code" value={lot.code} />
                <input type="hidden" name="sellable" value={String(!lot.sellable)} />
                <button type="submit" className="underline">
                  {lot.sellable ? "Bloquear para venda" : "Liberar para venda"}
                </button>
              </ActionForm>
            </div>
          </details>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Fotos</h2>
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {product.images.map((image) => (
            <li key={image.id} className="space-y-2">
              <ProductImage storageKey={image.storageKey} alt={image.altText ?? product.name} />
              <p className="text-xs">{image.isCover ? "Capa" : " "}</p>
              <ActionForm action={imageAction} className="flex flex-wrap gap-2 text-xs">
                {hidden}
                <input type="hidden" name="imageId" value={image.id} />
                {(
                  [
                    ["up", "←"],
                    ["down", "→"],
                    ["cover", "Capa"],
                    ["remove", "Remover"],
                  ] as const
                ).map(([intent, label]) => (
                  <button key={intent} type="submit" name="intent" value={intent} aria-label={intent === "up" ? "Mover para antes" : intent === "down" ? "Mover para depois" : undefined} className="underline">
                    {label}
                  </button>
                ))}
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={uploadImageAction} className="flex flex-wrap items-center gap-3">
          {hidden}
          <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required aria-label="Imagem" />
          <button type="submit" className={secondaryButton}>
            Enviar foto
          </button>
        </ActionForm>
      </section>
    </div>
  );
}
