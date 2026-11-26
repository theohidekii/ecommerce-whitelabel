import { MIN_PASSWORD_LENGTH } from "@skale/core";
import { changePassword } from "@skale/db/auth";
import { redirect } from "next/navigation";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { getSessionToken, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

async function changeAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("panel", { allowTemporaryPassword: true });
  const token = await getSessionToken();
  const read = fields(form);
  const result = await attempt(() =>
    changePassword(getDb(), {
      userId: user.id,
      current: read.text("current"),
      next: read.text("next"),
      keepToken: token!,
    }),
  );
  if (!result.error) redirect("/admin");
  return result;
}

export default async function Password() {
  const user = await requireUser("panel", { allowTemporaryPassword: true });
  return (
    <div className="max-w-sm space-y-4">
      <h1 className="text-2xl font-semibold">Trocar senha</h1>
      {user.mustChangePassword && <p>Sua senha é provisória. Escolha uma nova para continuar.</p>}
      <ActionForm action={changeAction} className="space-y-4">
        <Field label="Senha atual" name="current" type="password" autoComplete="current-password" required />
        <Field label="Nova senha" name="next" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} />
        <button type="submit" className={primaryButton}>
          Salvar
        </button>
      </ActionForm>
    </div>
  );
}
