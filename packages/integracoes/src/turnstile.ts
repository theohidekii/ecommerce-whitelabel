import { send as defaultSend, type Send } from "./http";

export async function verifyTurnstileToken(
  input: { secret: string; token: string; ip: string | null },
  send: Send = defaultSend,
) {
  if (!input.token) return false;
  try {
    const response = await send(
      new Request("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: new URLSearchParams({
          secret: input.secret,
          response: input.token,
          ...(input.ip ? { remoteip: input.ip } : {}),
        }),
        signal: AbortSignal.timeout(5000),
      }),
    );
    const body = (await response.json()) as { success?: boolean };
    return response.ok && body.success === true;
  } catch {
    return false;
  }
}
