import { can, parseCsv } from "@skale/core";
import { AdminError } from "@skale/db/admin";
import { importCatalog } from "@skale/db/import";
import type { Metadata } from "next";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Check, Field } from "@/components/inputs";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { attempt } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";

export const metadata: Metadata = { title: "Planilhas" };

async function importAction(_state: ActionState, form: FormData): Promise<ActionState> {
  "use server";
  const user = await requireUser("catalog");
  let message = "";
  const state = await attempt(async () => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new AdminError("Escolha um arquivo CSV.");
    if (file.size > 1024 * 1024) throw new AdminError("O limite é de 1 MB.");
    const apply = form.get("check") !== "on";
    const store = await getStoreConfig();
    const result = await importCatalog(getDb(), user.id, parseCsv(await file.text()), { unit: store.stockUnit, apply });
    if (result.errors.length > 0) {
      const first = result.errors.slice(0, 8).map((error) => `linha ${error.line}: ${error.message}`);
      throw new AdminError(`Nada foi gravado. ${result.errors.length} linha(s) com erro. ${first.join(" | ")}`);
    }
    const total = `${result.created} variante(s) nova(s) e ${result.updated} atualizada(s).`;
    message = apply ? `Importado: ${total}` : `Conferência sem erros: ${total} Nada foi gravado.`;
  });
  return state.error ? state : { message };
}

export default async function Spreadsheets() {
  const user = await requireUser("catalog");

  return (
    <div className="max-w-2xl space-y-10">
      <h1 className="text-2xl font-semibold">Planilhas</h1>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Exportar</h2>
        <p>
          <a href="/admin/planilhas/produtos" className="underline">
            Baixar produtos (CSV)
          </a>
        </p>
        {can(user, "settings") && (
          <form action="/admin/planilhas/pedidos" className="flex flex-wrap items-end gap-3 text-sm">
            <label className="space-y-1">
              <span className="block font-medium">Pedidos de</span>
              <input type="date" name="de" className={field} />
            </label>
            <label className="space-y-1">
              <span className="block font-medium">até</span>
              <input type="date" name="ate" className={field} />
            </label>
            <button type="submit" className={secondaryButton}>
              Baixar pedidos (CSV)
            </button>
            <p className="w-full text-muted-foreground">
              O arquivo tem dados pessoais dos clientes. Guarde com cuidado e apague quando não precisar.
            </p>
          </form>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Importar produtos</h2>
        <p className="text-sm text-muted-foreground">
          Baixe a planilha de produtos, edite e envie de volta. O SKU identifica a linha: se existe, é atualizada
          (células vazias não mudam nada); se não, é criada. A coluna &quot;entrada_estoque&quot; SOMA ao estoque a cada envio.
        </p>
        <ActionForm action={importAction} className="space-y-3">
          <Field label="Arquivo CSV" name="file" type="file" accept=".csv,text/csv" required />
          <Check label="Só conferir, sem gravar" name="check" defaultChecked />
          <button type="submit" className={primaryButton}>
            Enviar
          </button>
        </ActionForm>
      </section>
    </div>
  );
}
