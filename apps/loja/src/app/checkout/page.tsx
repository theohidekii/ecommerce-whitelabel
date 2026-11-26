import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listAddresses } from "@skale/db/customers";
import { Track } from "@/components/track";
import { getCurrentCart } from "@/lib/cart";
import { accountsEnabled, getCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";
import { CheckoutForm } from "./checkout-form";

export const metadata: Metadata = { title: "Finalizar compra", robots: { index: false } };

export default async function CheckoutPage() {
  const cart = await getCurrentCart();
  if (!cart || cart.items.length === 0 || cart.items.some((item) => item.problem)) redirect("/carrinho");

  const customer = await getCustomer();
  const account = customer && {
    name: customer.name,
    email: customer.email,
    addresses: (await listAddresses(getDb(), customer.id)).map((saved) => ({
      id: saved.id,
      zipCode: saved.zipCode,
      street: saved.street,
      number: saved.number,
      complement: saved.complement ?? "",
      district: saved.district,
      city: saved.city,
      state: saved.state,
    })),
  };

  return (
    <div className="space-y-6">
      <Track name="begin_checkout" lines={cart.items.map(({ sku, name, totalCents }) => ({ sku, name, totalCents }))} />
      <h1 className="text-2xl font-semibold">Finalizar compra</h1>
      <Link href="/carrinho" className="text-sm underline">
        Voltar ao carrinho
      </Link>
      {!account && accountsEnabled(await getStoreConfig()) && (
        <p className="text-sm">
          Já tem conta?{" "}
          <Link href="/conta/entrar" className="underline">
            Entre
          </Link>{" "}
          para preencher mais rápido. Comprar sem conta também funciona.
        </p>
      )}
      <CheckoutForm turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} account={account} />
    </div>
  );
}
