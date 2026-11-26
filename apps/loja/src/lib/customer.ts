import "server-only";
import type { StoreConfig } from "@skale/core";
import { CUSTOMER_SESSION_HOURS, getSessionUser } from "@skale/db/auth";
import { smtpConfigFromEnv } from "@skale/integracoes";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "./db";

// Cookie próprio: a sessão de cliente e a da equipe não se confundem.
const COOKIE = "account";

/** A conta depende de a loja conseguir enviar o link: servidor de e-mail e domínio. */
export const accountsEnabled = (store: StoreConfig) => !!store.domain && !!smtpConfigFromEnv(process.env);

export async function getCustomerToken() {
  return (await cookies()).get(COOKIE)?.value ?? null;
}

export async function setCustomerCookie(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CUSTOMER_SESSION_HOURS * 3600,
  });
}

export async function clearCustomerCookie() {
  (await cookies()).delete(COOKIE);
}

export const getCustomer = cache(async () => {
  const user = await getSessionUser(getDb(), await getCustomerToken());
  return user?.role === "customer" ? user : null;
});

/** Chame no começo de toda página e ação da conta. */
export async function requireCustomer() {
  return (await getCustomer()) ?? redirect("/conta/entrar");
}
