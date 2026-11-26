import "server-only";
import { clientIpFrom, createRateLimiter } from "@skale/core";
import { headers } from "next/headers";

const globals = globalThis as { skaleLimiter?: ReturnType<typeof createRateLimiter> };
export const rateLimit = (globals.skaleLimiter ??= createRateLimiter());

export function clientIp(requestHeaders: Headers) {
  return clientIpFrom(requestHeaders, Number(process.env.TRUSTED_PROXIES) || 1) ?? "desconhecido";
}

/** Limita uma ação por visitante. */
export async function allowVisitor(action: string, limit: number, windowMinutes: number) {
  return rateLimit(`${action}:${clientIp(await headers())}`, limit, windowMinutes * 60_000);
}
