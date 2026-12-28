import { isFavorite } from "@skale/db/catalog";
import Link from "next/link";
import { favoriteAction } from "@/app/conta/desejos/actions";
import { accountsEnabled, getCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";
import { ActionForm } from "./action-form";
import { secondaryButton } from "./ui";

/** Guardar na lista de desejos. Sem conta, leva ao login e volta para o produto. */
export async function WishButton({ productId, slug }: { productId: number; slug: string }) {
  const customer = await getCustomer();
  if (!customer) {
    if (!accountsEnabled(await getStoreConfig())) return null;
    return (
      <p className="text-sm">
        <Link href={`/conta/entrar?produto=${slug}`} className="underline">
          Entre para salvar na lista de desejos
        </Link>
      </p>
    );
  }
  const saved = await isFavorite(getDb(), customer.id, productId);
  return (
    <ActionForm action={favoriteAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="intent" value={saved ? "remove" : "add"} />
      <button type="submit" aria-pressed={saved} className={secondaryButton}>
        <span aria-hidden="true">{saved ? "♥" : "♡"}</span> {saved ? "Remover da lista de desejos" : "Salvar na lista de desejos"}
      </button>
      {saved && (
        <Link href="/conta/desejos" className="text-sm underline">
          Ver a lista
        </Link>
      )}
    </ActionForm>
  );
}
