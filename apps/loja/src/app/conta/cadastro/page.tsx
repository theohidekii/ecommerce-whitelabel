import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { accountsEnabled } from "@/lib/customer";
import { getStoreConfig } from "@/lib/store-config";
import { signupAction } from "../actions";

export const metadata: Metadata = { title: "Criar conta", robots: { index: false } };

export default async function Page() {
  const enabled = accountsEnabled(await getStoreConfig());
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Criar conta</h1>
      {enabled ? (
        <>
          <p className="text-sm text-muted-foreground">Enviamos um link para o seu e-mail. É por ele que você cria a senha.</p>
          <ActionForm action={signupAction} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} className="space-y-4">
            <Field label="Nome completo" name="name" autoComplete="name" required maxLength={80} />
            <Field label="E-mail" name="email" type="email" autoComplete="email" required />
            <button type="submit" className={primaryButton}>
              Receber o link
            </button>
          </ActionForm>
        </>
      ) : (
        <p>As contas não estão disponíveis nesta loja. Você pode comprar sem conta.</p>
      )}
      <p className="text-sm">
        <Link href="/conta/entrar" className="underline">
          Voltar para o login
        </Link>
      </p>
      <p className="text-sm text-muted-foreground">
        Ao criar a conta, você declara ter lido a{" "}
        <Link href="/privacidade" className="underline">
          Política de privacidade
        </Link>
        .
      </p>
    </div>
  );
}
