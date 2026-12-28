import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { field, primaryButton } from "@/components/ui";
import { getUser } from "@/lib/auth";
import { loginAction } from "./actions";

export const metadata: Metadata = { title: "Entrar", robots: { index: false } };

export default async function LoginPage() {
  if (await getUser()) redirect("/admin");
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Acesso da equipe</h1>
      <ActionForm action={loginAction} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">E-mail</span>
          <input name="email" type="email" autoComplete="username" required className={field} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Senha</span>
          <input name="password" type="password" autoComplete="current-password" required className={field} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Código de verificação (se você ligou o segundo fator)</span>
          <input name="code" autoComplete="one-time-code" maxLength={20} className={field} />
        </label>
        <button type="submit" className={primaryButton}>
          Entrar
        </button>
      </ActionForm>
    </div>
  );
}
