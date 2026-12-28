import type { Metadata } from "next";
import { headers } from "next/headers";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { getDb } from "@/lib/db";
import { accountsAvailable, getOrderQueue } from "@/lib/jobs";
import { allowVisitor, clientIp } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";

export const metadata: Metadata = { title: "Achar meu pedido", robots: { index: false } };

async function resendAction(_state: ActionState, form: FormData): Promise<ActionState> {
  "use server";
  if (!(await allowVisitor("order-links", 5, 30))) return { error: "Muitas tentativas. Aguarde alguns minutos." };
  if (!(await verifyTurnstile(form, clientIp(await headers())))) {
    return { error: "Não foi possível confirmar que você é uma pessoa. Tente de novo." };
  }
  if (!(await accountsAvailable(getDb()))) return { error: "O envio por e-mail não está disponível. Fale com a loja." };
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "E-mail inválido." };
  // A procura acontece na fila: a resposta é a mesma com ou sem pedido.
  await (await getOrderQueue()).sendShopMail({ kind: "links", email });
  return { message: "Se houver pedidos com este e-mail, os links vão chegar em instantes. Confira o spam." };
}

export default async function FindOrder() {
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Achar meu pedido</h1>
      <p className="text-sm text-muted-foreground">
        Informe o e-mail usado na compra. Enviamos para ele os links dos seus pedidos.
      </p>
      <ActionForm action={resendAction} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} className="space-y-4">
        <Field label="E-mail" name="email" type="email" autoComplete="email" required />
        <button type="submit" className={primaryButton}>
          Enviar os links
        </button>
      </ActionForm>
    </div>
  );
}
