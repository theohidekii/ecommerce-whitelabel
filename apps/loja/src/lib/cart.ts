import "server-only";
import { getCart } from "@skale/db/cart";
import { cookies } from "next/headers";
import { cache } from "react";
import { getDb } from "./db";
import { getStoreConfig } from "./store-config";

const COOKIE = "cart";
const THIRTY_DAYS = 60 * 60 * 24 * 30;

export async function getCartToken() {
  return (await cookies()).get(COOKIE)?.value ?? null;
}

/** Só funciona dentro de uma ação ou rota (que podem gravar cookie). */
export async function setCartToken(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: THIRTY_DAYS,
  });
}

export const getCurrentCart = cache(async () => {
  const [token, store] = await Promise.all([getCartToken(), getStoreConfig()]);
  return getCart(getDb(), token, store);
});
