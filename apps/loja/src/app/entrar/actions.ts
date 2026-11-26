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
    ipAddress: ip === "desconhecido" ? null : ip,
    userAgent: requestHeaders.get("user-agent"),
  });
  if (!result.ok) {
    return {
      error:
        result.reason === "locked"
          ? "Acesso bloqueado por tentativas erradas. Tente em 15 minutos."
          : "E-mail ou senha incorretos.",
    };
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
