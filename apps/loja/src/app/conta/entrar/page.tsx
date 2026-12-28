import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { accountsEnabled, getCustomer } from "@/lib/customer";
import { getStoreConfig } from "@/lib/store-config";
import { customerLoginAction } from "../actions";

export const metadata: Metadata = { title: "Entrar na minha conta", robots: { index: false } };

export default async function CustomerLogin({ searchParams }: { searchParams: Promise<{ produto?: string }> }) {
  const { produto } = await searchParams;
  if (await getCustomer()) redirect("/conta");
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Minha conta</h1>
      <ActionForm action={customerLoginAction} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} className="space-y-4">
        {typeof produto === "string" && <input type="hidden" name="produto" value={produto} />}
        <Field label="E-mail" name="email" type="email" autoComplete="username" required />
        <Field label="Senha" name="password" type="password" autoComplete="current-password" required />
        <button type="submit" className={primaryButton}>
          Entrar
        </button>
      </ActionForm>
      {accountsEnabled(await getStoreConfig()) && (
        <p className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href="/conta/cadastro" className="underline">
            Criar conta
          </Link>
          <Link href="/conta/recuperar" className="underline">
            Esqueci minha senha
          </Link>
        </p>
      )}
      <p className="text-sm text-muted-foreground">Você também pode comprar sem conta.</p>
    </div>
  );
}
