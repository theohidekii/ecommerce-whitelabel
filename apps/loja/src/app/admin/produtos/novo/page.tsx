import { listAllCategories } from "@skale/db/admin";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";
import { createProductAction } from "../actions";
import { ProductFields } from "../product-fields";

export default async function NewProduct() {
  await requireUser("catalog");
  const [categories, store] = await Promise.all([listAllCategories(getDb()), getStoreConfig()]);
  const unit = store.stockUnit;

  if (categories.length === 0) {
    return (
      <p>
        Cadastre primeiro uma{" "}
        <Link href="/admin/categorias" className="underline">
          categoria
        </Link>
        .
      </p>
    );
  }

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold">Novo produto</h1>
      <ActionForm action={createProductAction} className="space-y-5">
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 font-semibold">Unidade de venda</legend>
          <Field label="Símbolo" name="unitSymbol" required maxLength={10} defaultValue={unit.symbol} hint="un, m, kg..." />
          <Field label="Escala" name="unitScale" required inputMode="numeric" defaultValue={unit.scale} hint="Não muda depois que houver estoque." />
          <Field label="SKU" name="sku" required maxLength={60} />
        </fieldset>
        <ProductFields
          categories={categories}
          defaults={{ unitScale: unit.scale, minQuantity: unit.min, quantityStep: unit.step, singleLot: unit.singleLot }}
        />
        <button type="submit" className={primaryButton}>
          Cadastrar
        </button>
      </ActionForm>
    </div>
  );
}
