import { missingLegalData, shippingConfigSchema, validateStoreSettings } from "@skale/core";
import { AdminError } from "@skale/db/admin";
import { listStoreSettings, saveStoreSettings } from "@skale/db/settings";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Area, Field, moneyValue } from "@/components/inputs";
import { primaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getStoreConfig, resetStoreConfig } from "@/lib/store-config";

/** Chaves de texto que o dono da loja edita. Tema e integrações ficam fora do painel. */
const textKeys = [
  ["store.name", "Nome da loja"],
  ["store.footer_text", "Texto do rodapé"],
  ["contact.email", "E-mail de contato"],
  ["contact.phone", "Telefone"],
  ["contact.whatsapp", "WhatsApp"],
  ["contact.address", "Endereço"],
  ["shipping.policy_text", "Texto sobre a entrega"],
  ["store.favicon_url", "Ícone da aba: endereço de uma imagem quadrada (https://...)"],
  ["analytics.ga4_id", "Google Analytics: ID da métrica (G-...). Vazio: desligado"],
  ["analytics.meta_pixel_id", "Meta Pixel: ID (só números). Vazio: desligado"],
  ["legal.name", "Razão social ou nome completo"],
  ["legal.document", "CNPJ ou CPF"],
  ["legal.privacy_text", "Política de privacidade própria (vazio: modelo da loja)"],
  ["legal.terms_text", "Termos de compra próprios (vazio: modelo da loja)"],
  ["legal.returns_text", "Trocas e devoluções próprias (vazio: modelo da loja)"],
] as const;

async function saveAction(_state: ActionState, form: FormData) {
  "use server";
  await requireUser("settings");
  return attempt(async () => {
    const read = fields(form);
    const input: Record<string, unknown> = {
      "pricing.pix_discount_bps": read.optionalPercent("pix", "Desconto no PIX") ?? 0,
      "pricing.card_surcharge_bps": read.optionalPercent("card", "Acréscimo no cartão") ?? 0,
      "checkout.reservation_ttl_minutes": read.integer("ttl", "Validade da reserva"),
      "stock.low_alert": read.integer("lowStock", "Estoque baixo"),
      "pricing.interest_free_installments": read.integer("installments", "Parcelas sem juros"),
      "checkout.cancel_unpaid_after_hours": read.integer("cancelAfter", "Cancelar sem pagamento"),
    };
    const emptied: string[] = [];
    for (const [key] of textKeys) {
      const value = read.text(key);
      if (value) input[key] = value;
      else emptied.push(key);
    }
    const shipping = read.text("shipping");
    if (shipping) {
      try {
        input["shipping.config"] = shippingConfigSchema.parse(JSON.parse(shipping));
      } catch {
        throw new AdminError("A configuração de frete não é um JSON válido. Confira o exemplo no README.");
      }
    } else emptied.push("shipping.config");

    const sender = read.text("sender");
    if (sender) {
      try {
        input["shipping.sender"] = JSON.parse(sender);
      } catch {
        throw new AdminError("O remetente não é um JSON válido. Confira o exemplo no README.");
      }
    } else emptied.push("shipping.sender");

    let rows;
    try {
      rows = validateStoreSettings(input);
    } catch (error) {
      throw new AdminError(error instanceof Error ? error.message : "Configuração inválida.");
    }
    await saveStoreSettings(getDb(), rows, emptied);
    resetStoreConfig();
  });
}

export default async function Settings() {
  await requireUser("settings");
  const stored = new Map((await listStoreSettings(getDb())).map((row) => [row.key, row.value]));
  const text = (key: string) => {
    const value = stored.get(key);
    return typeof value === "string" ? value : "";
  };
  const number = (key: string) => (typeof stored.get(key) === "number" ? (stored.get(key) as number) : null);
  const shipping = stored.get("shipping.config");
  const sender = stored.get("shipping.sender");
  const missing = missingLegalData(await getStoreConfig());

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Configurações</h1>
      {missing.length > 0 && (
        <p role="alert" className="rounded-md border border-red-700 p-3 text-sm text-red-700">
          Antes de vender, preencha: {missing.join(", ")}. A lei exige que a loja se identifique.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Textos próprios usam texto simples: uma linha começando com &quot;## &quot; vira título.
      </p>
      <ActionForm action={saveAction} className="space-y-4">
        {textKeys.map(([key, label]) =>
          key.endsWith("_text") ? (
            <Area key={key} label={label} name={key} rows={3} defaultValue={text(key)} />
          ) : (
            <Field key={key} label={label} name={key} defaultValue={text(key)} />
          ),
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Desconto no PIX (%)" name="pix" inputMode="decimal" defaultValue={moneyValue(number("pricing.pix_discount_bps") ?? 0)} />
          <Field label="Acréscimo no cartão (%)" name="card" inputMode="decimal" defaultValue={moneyValue(number("pricing.card_surcharge_bps") ?? 0)} />
          <Field label="Reserva de estoque (min)" name="ttl" inputMode="numeric" required defaultValue={number("checkout.reservation_ttl_minutes") ?? 30} />
          <Field label="Avisar estoque baixo a partir de (0 = não avisar)" name="lowStock" inputMode="numeric" required defaultValue={number("stock.low_alert") ?? 5} />
          <Field label="Parcelas sem juros exibidas (1 = não mostrar)" name="installments" inputMode="numeric" required defaultValue={number("pricing.interest_free_installments") ?? 1} hint="Só informe se a conta do Mercado Pago assumir os juros dessas parcelas." />
          <Field label="Cancelar sem pagamento (horas; 0 = nunca)" name="cancelAfter" inputMode="numeric" required defaultValue={number("checkout.cancel_unpaid_after_hours") ?? 24} />
        </div>
        <Area
          label="Frete (JSON)"
          name="shipping"
          rows={12}
          spellCheck={false}
          hint="Origem, retirada, frete grátis e tabela por faixa de CEP. Exemplo no README."
          defaultValue={shipping ? JSON.stringify(shipping, null, 2) : ""}
        />
        <Area
          label="Remetente das etiquetas (JSON)"
          name="sender"
          rows={8}
          spellCheck={false}
          hint="Nome, CNPJ ou CPF, telefone, e-mail e endereço de quem envia. Exemplo no README."
          defaultValue={sender ? JSON.stringify(sender, null, 2) : ""}
        />
        <button type="submit" className={primaryButton}>
          Salvar
        </button>
      </ActionForm>
    </div>
  );
}
