import { formatMoney, formatQuantity } from "@skale/core";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { ProductImage } from "@/components/product-image";
import { ShippingEstimate } from "@/components/shipping-estimate";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { getCurrentCart } from "@/lib/cart";
import { problemMessages } from "@skale/db/cart";
import { cartEstimateAction, applyCouponAction, removeCouponAction, removeItemAction, updateItemAction } from "./actions";

export const metadata: Metadata = { title: "Carrinho", robots: { index: false } };

export default async function CartPage() {
  const cart = await getCurrentCart();

  if (!cart || cart.items.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Carrinho</h1>
        <p className="text-muted-foreground">Seu carrinho está vazio.</p>
        <Link href="/produtos" className={`inline-block ${primaryButton}`}>
          Ver produtos
        </Link>
      </div>
    );
  }

  const blocked = cart.items.some((item) => item.problem);
  const { totals } = cart;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Carrinho</h1>
        <ul className="divide-y divide-border border-y border-border">
          {cart.items.map((item) => {
            const unit = { symbol: item.unitSymbol, scale: item.unitScale };
            const options = Object.values(item.options).join(" / ");
            return (
              <li key={item.id} className="grid grid-cols-[5rem_1fr] gap-4 py-4">
                <ProductImage storageKey={item.coverKey} alt={item.name} />
                <div className="space-y-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <Link href={`/produto/${item.slug}?variante=${item.variantId}`} className="font-medium hover:underline">
                        {item.name}
                      </Link>
                      {options && <p className="text-sm text-muted-foreground">{options}</p>}
                      <p className="text-sm text-muted-foreground">
                        {formatMoney(item.unitPriceCents)} /{item.unitSymbol}
                      </p>
                    </div>
                    <strong>{formatMoney(item.totalCents)}</strong>
                  </div>

                  {item.problem && (
                    <p role="alert" className="text-sm text-red-700">
                      {problemMessages[item.problem]}
                    </p>
                  )}

                  <div className="flex flex-wrap items-start gap-2">
                    <ActionForm action={updateItemAction} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="itemId" value={item.id} />
                      <input type="hidden" name="scale" value={item.unitScale} />
                      <input
                        key={item.quantity}
                        name="quantity"
                        inputMode="decimal"
                        required
                        aria-label={`Quantidade de ${item.name} em ${item.unitSymbol}`}
                        defaultValue={formatQuantity(item.quantity, { ...unit, symbol: "" }).trim().replaceAll(".", "")}
                        className={`${field} w-24!`}
                      />
                      <span className="text-sm">{item.unitSymbol}</span>
                      <button type="submit" className={secondaryButton}>
                        Atualizar
                      </button>
                    </ActionForm>
                    <ActionForm action={removeItemAction}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <button type="submit" className={secondaryButton}>
                        Remover
                      </button>
                    </ActionForm>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <aside className="space-y-4 self-start rounded-md bg-muted p-4">
        <h2 className="text-lg font-semibold">Resumo</h2>

        {cart.coupon ? (
          <div className="space-y-2 text-sm">
            <p>
              Cupom <strong>{cart.coupon.code}</strong>
              {cart.coupon.message && <span className="block text-red-700">{cart.coupon.message}</span>}
            </p>
            <ActionForm action={removeCouponAction}>
              <button type="submit" className="underline">
                Remover cupom
              </button>
            </ActionForm>
          </div>
        ) : (
          <ActionForm action={applyCouponAction} className="flex flex-wrap gap-2">
            <input name="code" required maxLength={50} placeholder="Cupom" aria-label="Cupom" className={`${field} flex-1`} />
            <button type="submit" className={secondaryButton}>
              Aplicar
            </button>
          </ActionForm>
        )}

        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{formatMoney(totals.subtotalCents)}</dd>
          </div>
          {totals.couponDiscountCents > 0 && (
            <div className="flex justify-between">
              <dt>Desconto do cupom</dt>
              <dd>- {formatMoney(totals.couponDiscountCents)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
            <dt>Total sem frete</dt>
            <dd>{formatMoney(totals.totalCents)}</dd>
          </div>
          {cart.pixTotalCents !== totals.totalCents && (
            <div className="flex justify-between">
              <dt>No PIX</dt>
              <dd>{formatMoney(cart.pixTotalCents)}</dd>
            </div>
          )}
          {cart.cardTotalCents !== totals.totalCents && (
            <div className="flex justify-between">
              <dt>No cartão</dt>
              <dd>{formatMoney(cart.cardTotalCents)}</dd>
            </div>
          )}
        </dl>

        <ShippingEstimate key={totals.totalCents} quote={cartEstimateAction} />

        {blocked ? (
          <p className="text-sm">Ajuste os itens marcados para continuar.</p>
        ) : (
          <Link href="/checkout" className={`block text-center ${primaryButton}`}>
            Finalizar compra
          </Link>
        )}
      </aside>
    </div>
  );
}
