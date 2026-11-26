import "server-only";
import { verifyTurnstileToken } from "@skale/integracoes";

/** Sem as duas chaves configuradas, a verificação fica desligada. */
export async function verifyTurnstile(form: FormData, ip: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !process.env.TURNSTILE_SITE_KEY) return true;
  const token = String(form.get("cf-turnstile-response") ?? "");
  return verifyTurnstileToken({ secret, token, ip: ip === "desconhecido" ? null : ip });
}
