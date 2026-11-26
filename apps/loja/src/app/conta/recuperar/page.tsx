import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { accountsEnabled } from "@/lib/customer";
import { getStoreConfig } from "@/lib/store-config";
import { recoverAction } from "../actions";

export const metadata: Metadata = { title: "Esqueci minha senha", robots: { index: false } };

export default async function Page() {
  const enabled = accountsEnabled(await getStoreConfig());
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Esqueci minha senha</h1>
      {enabled ? (
        <>
          <p className="text-sm text-muted-foreground">Informe o e-mail da conta para receber um link de troca de senha.</p>
          <ActionForm action={recoverAction} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} className="space-y-4">
            <Field label="E-mail" name="email" type="email" autoComplete="email" required />
            <button type="submit" className={primaryButton}>
              Enviar o link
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
    </div>
  );
}
