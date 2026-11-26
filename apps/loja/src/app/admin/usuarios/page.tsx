import { staffPermissions } from "@skale/core";
import { createUser, listTeam, resetPassword, updateUserAccess } from "@skale/db/auth";
import { randomBytes } from "node:crypto";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Check, Field } from "@/components/inputs";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

const roleOf = (value: string) => (value === "store_admin" || value === "customer" ? value : "store_staff");
const permissionsOf = (form: FormData) => form.getAll("permissions").map(String);

async function createAction(_state: ActionState, form: FormData) {
  "use server";
  await requireUser("users");
  const password = randomBytes(12).toString("base64url");
  const read = fields(form);
  const role = roleOf(read.text("role"));
  const result = await attempt(() =>
    createUser(getDb(), {
      name: read.text("name"),
      email: read.text("email"),
      password,
      role,
      permissions: role === "store_staff" ? permissionsOf(form).filter((p) => Object.hasOwn(staffPermissions, p)) : [],
      mustChangePassword: true,
    }),
  );
  return result.error ? result : { message: `Usuário criado. Senha provisória (mostrada só agora): ${password}` };
}

async function accessAction(_state: ActionState, form: FormData): Promise<ActionState> {
  "use server";
  const actor = await requireUser("users");
  const read = fields(form);
  if (form.get("intent") === "reset") {
    const password = randomBytes(12).toString("base64url");
    const result = await attempt(async () => {
      const target = (await listTeam(getDb())).find((u) => u.id === read.integer("id", "Usuário"));
      if (!target || target.role === "platform_admin" || target.id === actor.id) {
        return;
      }
      await resetPassword(getDb(), target.email, password);
    });
    return result.error ? result : { message: `Senha provisória (mostrada só agora): ${password}` };
  }
  return attempt(() =>
    updateUserAccess(getDb(), actor.id, read.integer("id", "Usuário"), {
      role: roleOf(read.text("role")),
      permissions: permissionsOf(form),
    }),
  );
}

function AccessFields({ role, permissions }: { role: string; permissions: string[] }) {
  return (
    <>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Perfil</span>
        <select name="role" defaultValue={role} className={field}>
          <option value="store_staff">Equipe</option>
          <option value="store_admin">Administrador</option>
          <option value="customer">Sem acesso</option>
        </select>
      </label>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="text-sm font-medium">Permissões da equipe</legend>
        {Object.entries(staffPermissions).map(([key, label]) => (
          <Check key={key} label={label} name="permissions" value={key} defaultChecked={permissions.includes(key)} />
        ))}
      </fieldset>
    </>
  );
}

export default async function Team() {
  const actor = await requireUser("users");
  const team = await listTeam(getDb());
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Equipe</h1>
      <ActionForm action={createAction} className="space-y-3 rounded-md border border-border p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome" name="name" required maxLength={100} />
          <Field label="E-mail" name="email" type="email" required maxLength={200} />
        </div>
        <AccessFields role="store_staff" permissions={[]} />
        <button type="submit" className={primaryButton}>
          Adicionar
        </button>
      </ActionForm>
      <ul className="space-y-3">
        {team.map((user) => (
          <li key={user.id} className="rounded-md border border-border p-4">
            <p className="font-medium">
              {user.name} <span className="font-normal text-muted-foreground">{user.email}</span>
            </p>
            {user.id === actor.id || user.role === "platform_admin" ? (
              <p className="text-sm text-muted-foreground">
                {user.id === actor.id ? "Este é você." : "Conta da plataforma."}
              </p>
            ) : (
              <ActionForm action={accessAction} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={user.id} />
                <AccessFields role={user.role} permissions={user.permissions} />
                <div className="flex gap-3">
                  <button type="submit" className={secondaryButton}>
                    Salvar acesso
                  </button>
                  <button type="submit" name="intent" value="reset" className="text-sm underline">
                    Gerar nova senha
                  </button>
                </div>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
