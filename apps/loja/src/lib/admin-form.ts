import "server-only";
import { AfterSalesError } from "@skale/db/aftersales";
import { parseMoney, parseQuantity } from "@skale/core";
import { AdminError } from "@skale/db/admin";
import { AuthError } from "@skale/db/auth";
import { OrderError } from "@skale/db/orders";
import { StockError } from "@skale/db/stock";
import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";

/** Leitura dos campos de um formulário do painel; valor errado vira mensagem. */
export function fields(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const invalid = (label: string): never => {
    throw new AdminError(`Confira o campo "${label}".`);
  };
  const integer = (name: string, label: string) => {
    const value = text(name);
    return /^\d{1,9}$/.test(value) ? Number(value) : invalid(label);
  };
  return {
    text,
    optional: (name: string) => text(name) || null,
    flag: (name: string) => form.get(name) === "on",
    integer,
    optionalInteger: (name: string, label: string) => (text(name) ? integer(name, label) : null),
    money: (name: string, label: string) => parseMoney(text(name)) ?? invalid(label),
    optionalMoney: (name: string, label: string) =>
      text(name) ? (parseMoney(text(name)) ?? invalid(label)) : null,
    /** "5" ou "2,5" por cento, em pontos-base. */
    optionalPercent: (name: string, label: string) => {
      if (!text(name)) return null;
      const points = parseMoney(text(name).replace("%", ""));
      return points !== null && points <= 10_000 ? points : invalid(label);
    },
    quantity: (name: string, label: string, scale: number) => parseQuantity(text(name), scale) ?? invalid(label),
  };
}

/** Erros esperados viram mensagem na tela. */
export async function attempt(run: () => Promise<unknown>): Promise<ActionState> {
  try {
    await run();
  } catch (error) {
    if (
      error instanceof AfterSalesError || error instanceof AdminError ||
      error instanceof AuthError ||
      error instanceof OrderError ||
      error instanceof StockError
    ) {
      return { error: error.message };
    }
    throw error;
  }
  refresh();
  return {};
}
