import { formatQuantity } from "@skale/core";
import { Area, Check, Field, moneyValue } from "@/components/inputs";
import { field } from "@/components/ui";
import type { getAdminProduct } from "@skale/db/admin";

type Product = NonNullable<Awaited<ReturnType<typeof getAdminProduct>>>;
type Defaults = { unitScale: number; minQuantity: number; quantityStep: number; singleLot: boolean };

const quantityValue = (quantity: number, scale: number) =>
  formatQuantity(quantity, { symbol: "", scale }).trim().replaceAll(".", "");

/** Campos comuns à criação e à edição. */
export function ProductFields({
  categories,
  product,
  defaults,
}: {
  categories: { id: number; name: string }[];
  product?: Product;
  defaults: Defaults;
}) {
  const unit = product ?? defaults;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" name="name" required maxLength={200} defaultValue={product?.name} />
        <label className="block space-y-1">
          <span className="text-sm font-medium">Categoria</span>
          <select name="categoryId" required defaultValue={product?.categoryId} className={field}>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <Field label="Preço por unidade de venda (R$)" name="price" required inputMode="decimal" defaultValue={moneyValue(product?.priceCents ?? null)} />
        <Field label='Preço "de" (R$)' name="compareAt" inputMode="decimal" defaultValue={moneyValue(product?.compareAtPriceCents ?? null)} hint="Preencha para marcar promoção." />
        <Field label="Desconto no PIX (%)" name="pixDiscount" inputMode="decimal" defaultValue={moneyValue(product?.pixDiscountBps ?? null)} hint="Vazio: usa o da loja." />
        <Field label="Marca" name="brand" defaultValue={product?.brand ?? ""} />
      </div>
      <Field label="Descrição curta" name="shortDescription" maxLength={300} defaultValue={product?.shortDescription ?? ""} />
      <Area label="Descrição" name="description" defaultValue={product?.description ?? ""} />
      <Area
        label="Ficha técnica"
        name="specs"
        hint="Uma informação por linha, no formato Nome: valor."
        defaultValue={Object.entries(product?.specs ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n")}
      />
      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 font-semibold">Quantidade por item</legend>
        <Field label="Mínimo" name="minQuantity" required inputMode="decimal" defaultValue={quantityValue(unit.minQuantity, unit.unitScale)} />
        <Field label="Passo" name="quantityStep" required inputMode="decimal" defaultValue={quantityValue(unit.quantityStep, unit.unitScale)} />
        <Check label="Sai de um único lote" name="singleLot" defaultChecked={unit.singleLot} />
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-4">
        <legend className="mb-2 font-semibold">Frete (por unidade de venda)</legend>
        <Field label="Peso (g)" name="weight" required inputMode="numeric" defaultValue={product?.weightGramsPerUnit} />
        <Field label="Comprimento (cm)" name="length" required inputMode="numeric" defaultValue={product?.packageLengthCm} />
        <Field label="Largura (cm)" name="width" required inputMode="numeric" defaultValue={product?.packageWidthCm} />
        <Field label="Altura somada (mm)" name="height" required inputMode="numeric" defaultValue={product?.packageHeightMmPerUnit} />
      </fieldset>
      <div className="flex gap-6">
        <Check label="À venda" name="active" defaultChecked={product?.active ?? true} />
        <Check label="Destaque" name="featured" defaultChecked={product?.featured ?? false} />
      </div>
    </>
  );
}
