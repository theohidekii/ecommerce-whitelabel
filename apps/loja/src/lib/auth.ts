import "server-only";
import { can, type Area } from "@skale/core";
import { getSessionUser, SESSION_HOURS } from "@skale/db/auth";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "./db";

const COOKIE = "session";

export async function getSessionToken() {
  return (await cookies()).get(COOKIE)?.value ?? null;
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(COOKIE);
}

export const getUser = cache(async () => getSessionUser(getDb(), await getSessionToken()));

/**
 * Chame no começo de TODA página e ação do painel: o layout sozinho não protege
 * as ações do servidor.
 */
export async function requireUser(area: Area, options: { allowTemporaryPassword?: boolean } = {}) {
  const user = await getUser();
  if (!user) redirect("/entrar");
  if (user.mustChangePassword && !options.allowTemporaryPassword) redirect("/admin/senha");
  if (!can(user, area)) forbidden();
  return user;
}
