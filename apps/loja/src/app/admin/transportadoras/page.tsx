import { shippingConfigSchema, validateStoreSettings } from "@skale/core";
import { AdminError } from "@skale/db/admin";
import { saveStoreSettings } from "@skale/db/settings";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, type ActionState } from "@/components/action-form";
import { primaryButton } from "@/components/ui";
import { attempt } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { carrierServices } from "@/lib/carriers";
import { getDb } from "@/lib/db";
import { getStoreConfig, resetStoreConfig } from "@/lib/store-config";

export const metadata: Metadata = { title: "Transportadoras" };

async function saveAction(_state: ActionState, form: FormData): Promise<ActionState> {
  "use server";
  await requireUser("settings");
  return attempt(async () => {
    const services = [...new Set(form.getAll("service").map(String))];
    const current = (await getStoreConfig()).shipping;
    let rows;
    try {
      rows = validateStoreSettings({ "shipping.config": shippingConfigSchema.parse({ ...current, services }) });
    } catch {
      throw new AdminError("Não foi possível salvar. Confira a configuração de frete.");
    }
    await saveStoreSettings(getDb(), rows);
    resetStoreConfig();
  });
}

export default async function Carriers() {
  await requireUser("settings");
  const [store, services] = await Promise.all([getStoreConfig(), carrierServices()]);
  const chosen = new Set(store.shipping.services);
  const companies = [...new Set((services ?? []).map((service) => service.company))];
  const missing = [
    !process.env.MELHORENVIO_TOKEN && "o token do Melhor Envio no servidor (MELHORENVIO_TOKEN)",
    !store.shipping.originZip && "o CEP de origem (originZip) na configuração de frete",
  ].filter(Boolean);

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Transportadoras</h1>
      <p className="text-sm text-muted-foreground">
        Os serviços marcados são cotados no produto, no carrinho e no checkout. Cada um só aparece para o cliente
        quando atende o CEP e o tamanho do pacote.
      </p>
      {missing.length > 0 && (
        <p role="alert" className="rounded-md border border-red-700 p-3 text-sm text-red-700">
          A cotação só funciona depois de definir {missing.join(" e ")}. Até lá vale a tabela própria.
        </p>
      )}
      {!services ? (
        <p>
          Não foi possível buscar a lista no Melhor Envio agora. Tente de novo ou edite os códigos em{" "}
          <Link href="/admin/configuracoes" className="underline">
            Configurações
          </Link>
          .
        </p>
      ) : (
        <ActionForm action={saveAction} className="space-y-5">
          {companies.map((company) => (
            <fieldset key={company} className="space-y-2">
              <legend className="font-medium">{company}</legend>
              {services
                .filter((service) => service.company === company)
                .map((service) => (
                  <label key={service.id} className="flex items-start gap-3 text-sm">
                    <input type="checkbox" name="service" value={service.id} defaultChecked={chosen.has(service.id)} className="mt-1" />
                    <span>
                      {service.name}
                      {(service.needsInvoice || service.needsAgency) && (
                        <span className="block text-muted-foreground">
                          {service.needsInvoice && "A etiqueta exige nota fiscal. "}
                          {service.needsAgency && "A etiqueta precisa ser gerada no site do Melhor Envio (pede agência)."}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
            </fieldset>
          ))}
          <button type="submit" className={primaryButton}>
            Salvar
          </button>
        </ActionForm>
      )}
    </div>
  );
}
