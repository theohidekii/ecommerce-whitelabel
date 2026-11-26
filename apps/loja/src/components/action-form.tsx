"use client";

import { useActionState, type ReactNode } from "react";

export type ActionState = { error?: string; message?: string };

/** Formulário de ação do servidor que mostra a mensagem de erro e trava enquanto envia. */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={className}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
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
