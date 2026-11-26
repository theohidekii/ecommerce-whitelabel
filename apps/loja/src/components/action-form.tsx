"use client";

import { useActionState, type ReactNode } from "react";
import { Turnstile } from "./turnstile";

export type ActionState = { error?: string; message?: string };

/** Formulário de ação do servidor que mostra a mensagem de erro e trava enquanto envia. */
export function ActionForm({
  action,
  children,
  className,
  turnstileSiteKey,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  /** Mostra a verificação do Cloudflare, renovada a cada envio. */
  turnstileSiteKey?: string | undefined;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={className}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      <Turnstile siteKey={turnstileSiteKey} attempt={state} />
      {state.message && (
        <p role="status" className="w-full text-sm font-medium break-all">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className="w-full text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
