import { accountLinkWorks } from "@skale/db/customers";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { getDb } from "@/lib/db";
import { setPasswordAction } from "../../actions";

// O endereço dá acesso à conta: não indexar nem repassar a outros sites.
export const metadata: Metadata = { title: "Criar senha", robots: { index: false }, referrer: "no-referrer" };

export default async function SetPassword({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await accountLinkWorks(getDb(), token))) {
    return (
      <div className="mx-auto max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Link vencido</h1>
        <p>Este link não vale mais.</p>
        <Link href="/conta/recuperar" className="underline">
          Pedir um novo
        </Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Criar senha</h1>
      <ActionForm action={setPasswordAction} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        <Field label="Nova senha" name="password" type="password" autoComplete="new-password" required minLength={10} hint="Ao menos 10 caracteres." />
        <Field label="Repita a senha" name="confirm" type="password" autoComplete="new-password" required minLength={10} />
        <button type="submit" className={primaryButton}>
          Salvar e entrar
        </button>
      </ActionForm>
    </div>
  );
}
