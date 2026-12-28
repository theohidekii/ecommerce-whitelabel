"use server";

import { personName } from "@skale/core";
import { afterLogin } from "@/lib/after-login";
import { AuthError, login, logout } from "@skale/db/auth";
import { deleteAddress, setPasswordWithLink } from "@skale/db/customers";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/action-form";
import {
  accountsEnabled,
  clearCustomerCookie,
  getCustomerToken,
  requireCustomer,
  setCustomerCookie,
} from "@/lib/customer";
import { getDb } from "@/lib/db";
import { getOrderQueue } from "@/lib/jobs";
import { allowVisitor, clientIp } from "@/lib/rate-limit";
import { getStoreConfig } from "@/lib/store-config";
import { verifyTurnstile } from "@/lib/turnstile";

const TOO_MANY = { error: "Muitas tentativas. Aguarde alguns minutos." };
const ROBOT = { error: "Não foi possível confirmar que você é uma pessoa. Tente de novo." };
/** A mesma resposta exista ou não a conta, para ninguém descobrir quem é cliente. */
const SENT = { message: "Pronto. Se este e-mail puder ter uma conta, você vai receber um link em instantes. Confira o spam." };

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

async function visitor() {
  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  return { ip, ipAddress: ip === "desconhecido" ? null : ip, userAgent: requestHeaders.get("user-agent") };
}

async function sendLink(form: FormData, name: string | undefined): Promise<ActionState> {
  if (!(await allowVisitor("account-mail", 5, 60))) return TOO_MANY;
  if (!(await verifyTurnstile(form, (await visitor()).ip))) return ROBOT;
  if (!accountsEnabled(await getStoreConfig())) return { error: "As contas não estão disponíveis nesta loja." };
  const email = text(form, "email").toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "E-mail inválido." };
  await (await getOrderQueue()).requestAccountLink({ email, name });
  return SENT;
}

export async function signupAction(_state: ActionState, form: FormData) {
  // O nome abre o e-mail enviado ao endereço digitado: mesmas regras do checkout.
  const name = personName.safeParse(text(form, "name"));
  if (!name.success) return { error: name.error.issues[0]!.message };
  return sendLink(form, name.data);
}

export async function recoverAction(_state: ActionState, form: FormData) {
  return sendLink(form, undefined);
}

export async function customerLoginAction(_state: ActionState, form: FormData): Promise<ActionState> {
  if (!(await allowVisitor("customer-login", 10, 10))) return TOO_MANY;
  const from = await visitor();
  if (!(await verifyTurnstile(form, from.ip))) return ROBOT;
  const result = await login(getDb(), {
    audience: "customer",
    email: text(form, "email").slice(0, 200),
    password: String(form.get("password") ?? "").slice(0, 200),
    ipAddress: from.ipAddress,
    userAgent: from.userAgent,
  });
  if (!result.ok) {
    return { error: "E-mail ou senha incorretos. Depois de várias tentativas erradas, aguarde 15 minutos." };
  }
  await setCustomerCookie(result.token);
  redirect(afterLogin(text(form, "produto")));
}

export async function setPasswordAction(_state: ActionState, form: FormData): Promise<ActionState> {
  if (!(await allowVisitor("set-password", 10, 10))) return TOO_MANY;
  const password = String(form.get("password") ?? "").slice(0, 300);
  if (password !== String(form.get("confirm") ?? "").slice(0, 300)) return { error: "As senhas não são iguais." };
  const from = await visitor();
  let session;
  try {
    session = await setPasswordWithLink(getDb(), {
      token: text(form, "token"),
      password,
      ipAddress: from.ipAddress,
      userAgent: from.userAgent,
    });
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message };
    throw error;
  }
  await setCustomerCookie(session.token);
  redirect("/conta");
}

export async function customerLogoutAction() {
  const token = await getCustomerToken();
  if (token) await logout(getDb(), token);
  await clearCustomerCookie();
  redirect("/conta/entrar");
}

export async function deleteAddressAction(_state: ActionState, form: FormData): Promise<ActionState> {
  const customer = await requireCustomer();
  await deleteAddress(getDb(), customer.id, Number(text(form, "id")) || 0);
  refresh();
  return {};
}
