import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Turnstile } from "@/components/turnstile";
import { field, primaryButton } from "@/components/ui";
import { getUser } from "@/lib/auth";
import { loginAction } from "./actions";

export const metadata: Metadata = { title: "Entrar", robots: { index: false } };

export default async function LoginPage() {
  if (await getUser()) redirect("/admin");
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Acesso da equipe</h1>
      <ActionForm action={loginAction} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">E-mail</span>
          <input name="email" type="email" autoComplete="username" required className={field} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Senha</span>
          <input name="password" type="password" autoComplete="current-password" required className={field} />
        </label>
        <Turnstile siteKey={process.env.TURNSTILE_SITE_KEY} />
        <button type="submit" className={primaryButton}>
          Entrar
        </button>
      </ActionForm>
    </div>
  );
}
