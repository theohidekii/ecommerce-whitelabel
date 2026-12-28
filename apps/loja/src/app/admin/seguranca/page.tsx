import { AuthError, confirmTotp, disableTotp, startTotp, totpEnabled } from "@skale/db/auth";
import { totpUri } from "@skale/core/totp";
import type { Metadata } from "next";
import { refresh } from "next/cache";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton, secondaryButton } from "@/components/ui";
import { getSessionToken, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { allowVisitor } from "@/lib/rate-limit";
import { getStoreConfig } from "@/lib/store-config";

export const metadata: Metadata = { title: "Segurança" };

async function confirmAction(_state: ActionState, form: FormData): Promise<ActionState> {
  "use server";
  const user = await requireUser("panel");
  if (!(await allowVisitor("totp", 10, 10))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  try {
    const codes = await confirmTotp(getDb(), user.id, String(form.get("code") ?? ""), process.env.CREDENTIALS_KEY ?? "", (await getSessionToken()) ?? undefined);
    // Sem recarregar a tela: os códigos aparecem uma única vez.
    return { message: `Ligado. Guarde estes códigos de recuperação, cada um vale uma vez: ${codes.join("  ")}` };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message };
    throw error;
  }
}

async function disableAction(_state: ActionState, form: FormData): Promise<ActionState> {
  "use server";
  const user = await requireUser("panel");
  if (!(await allowVisitor("totp", 10, 10))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  try {
    await disableTotp(getDb(), user.id, String(form.get("password") ?? ""));
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message };
    throw error;
  }
  refresh();
  return {};
}

export default async function Security() {
  const user = await requireUser("panel");
  const enabled = await totpEnabled(getDb(), user.id);
  const key = process.env.CREDENTIALS_KEY;
  const secret = !enabled && key ? await startTotp(getDb(), user.id, key) : null;
  const store = await getStoreConfig();

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold">Segundo fator</h1>
      {enabled ? (
        <>
          <p>Ligado. Além da senha, o login pede o código do seu aplicativo.</p>
          <ActionForm action={disableAction} className="space-y-3">
            <Field label="Senha, para desligar" name="password" type="password" autoComplete="current-password" required />
            <button type="submit" className={secondaryButton}>
              Desligar
            </button>
          </ActionForm>
        </>
      ) : !secret ? (
        <p>Para usar, o administrador do sistema precisa definir CREDENTIALS_KEY no servidor.</p>
      ) : (
        <>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>Abra um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, 1Password...).</li>
            <li>
              Adicione uma conta com esta chave:{" "}
              <code className="rounded bg-muted px-2 py-1 break-all">{secret.match(/.{4}/g)!.join(" ")}</code>
              <span className="block">
                No celular, você também pode{" "}
                <a href={totpUri(secret, user.email, store.name)} className="underline">
                  abrir direto no aplicativo
                </a>
                .
              </span>
            </li>
            <li>Digite o código de seis números que aparecer.</li>
          </ol>
          <ActionForm action={confirmAction} className="space-y-3">
            <Field label="Código" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
            <button type="submit" className={primaryButton}>
              Ligar segundo fator
            </button>
          </ActionForm>
        </>
      )}
    </div>
  );
}
