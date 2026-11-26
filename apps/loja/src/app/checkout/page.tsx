import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCart } from "@/lib/cart";
import { CheckoutForm } from "./checkout-form";

export const metadata: Metadata = { title: "Finalizar compra", robots: { index: false } };

export default async function CheckoutPage() {
  const cart = await getCurrentCart();
  if (!cart || cart.items.length === 0 || cart.items.some((item) => item.problem)) redirect("/carrinho");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Finalizar compra</h1>
      <Link href="/carrinho" className="text-sm underline">
        Voltar ao carrinho
      </Link>
      <CheckoutForm turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} />
    </div>
  );
}
