"use server";

import { login, logout } from "@skale/db/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/action-form";
import { clearSessionCookie, getSessionToken, setSessionCookie } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";

export async function loginAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  if (!rateLimit(`login:${ip}`, 10, 10 * 60_000)) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  if (!(await verifyTurnstile(form, ip))) return { error: "Não foi possível confirmar que você é uma pessoa." };

  const result = await login(getDb(), {
    email: String(form.get("email") ?? "").slice(0, 200),
    password: String(form.get("password") ?? "").slice(0, 200),
    code: String(form.get("code") ?? "").slice(0, 20),
    secretKey: process.env.CREDENTIALS_KEY,
    ipAddress: ip === "desconhecido" ? null : ip,
    userAgent: requestHeaders.get("user-agent"),
  });
  if (!result.ok) {
    if (result.reason === "code_required") {
      return { error: "Informe a senha de novo junto com o código de verificação do seu aplicativo." };
    }
    return { error: "E-mail ou senha incorretos. Depois de várias tentativas erradas, aguarde 15 minutos." };
  }
  await setSessionCookie(result.token);
  redirect("/admin");
}

export async function logoutAction() {
  const token = await getSessionToken();
  if (token) await logout(getDb(), token);
  await clearSessionCookie();
  redirect("/entrar");
}
