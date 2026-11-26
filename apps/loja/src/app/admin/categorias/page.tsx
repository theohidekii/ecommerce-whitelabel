import { createCategory, deleteCategory, listAllCategories, updateCategory } from "@skale/db/admin";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Check, Field } from "@/components/inputs";
import { primaryButton, secondaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

async function createAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("catalog");
  return attempt(() => createCategory(getDb(), user.id, { name: fields(form).text("name") }));
}

async function updateAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("catalog");
  return attempt(async () => {
    const read = fields(form);
    const id = read.integer("id", "Categoria");
    if (form.get("intent") === "delete") return deleteCategory(getDb(), user.id, id);
    return updateCategory(getDb(), user.id, id, {
      name: read.text("name"),
      position: read.integer("position", "Ordem"),
      active: read.flag("active"),
    });
  });
}

export default async function Categories() {
  await requireUser("catalog");
  const categories = await listAllCategories(getDb());
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Categorias</h1>
      <ActionForm action={createAction} className="flex flex-wrap items-end gap-3">
        <Field label="Nova categoria" name="name" required maxLength={100} />
        <button type="submit" className={primaryButton}>
          Criar
        </button>
      </ActionForm>
      <ul className="divide-y divide-border">
        {categories.map((category) => (
          <li key={category.id} className="py-3">
            <ActionForm action={updateAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={category.id} />
              <Field label="Nome" name="name" required defaultValue={category.name} />
              <Field label="Ordem" name="position" inputMode="numeric" required defaultValue={category.position} />
              <Check label="Visível" name="active" defaultChecked={category.active} />
              <button type="submit" className={secondaryButton}>
                Salvar
              </button>
              {category.productCount === 0 ? (
                <button type="submit" name="intent" value="delete" className="text-sm underline">
                  Apagar
                </button>
              ) : (
                <span className="text-sm text-muted-foreground">{category.productCount} produto(s)</span>
              )}
            </ActionForm>
          </li>
        ))}
      </ul>
    </div>
  );
}
