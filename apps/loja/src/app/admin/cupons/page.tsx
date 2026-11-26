import { formatMoney } from "@skale/core";
import { AdminError, createCoupon, listCoupons, setCouponActive } from "@skale/db/admin";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

async function createAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("coupons");
  return attempt(async () => {
    const read = fields(form);
    const type = read.text("type") === "fixed" ? "fixed" : "percent";
    const value =
      type === "fixed" ? read.money("value", "Valor") : read.optionalPercent("value", "Valor");
    if (value === null) throw new AdminError('Confira o campo "Valor".');
    const validUntil = read.optional("validUntil");
    if (validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) throw new AdminError('Confira o campo "Validade".');
    await createCoupon(getDb(), user.id, {
      code: read.text("code"),
      type,
      value,
      minOrderCents: read.optionalMoney("minOrder", "Pedido mínimo"),
      usageLimit: read.optionalInteger("usageLimit", "Limite de usos"),
      validUntil,
    });
  });
}

async function toggleAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("coupons");
  return attempt(() =>
    setCouponActive(getDb(), user.id, fields(form).integer("id", "Cupom"), form.get("active") === "true"),
  );
}

export default async function Coupons() {
  await requireUser("coupons");
  const coupons = await listCoupons(getDb());
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Cupons</h1>
      <ActionForm action={createAction} className="grid items-end gap-3 sm:grid-cols-3">
        <Field label="Código" name="code" required maxLength={50} />
        <label className="block space-y-1">
          <span className="text-sm font-medium">Tipo</span>
          <select name="type" className={field}>
            <option value="percent">Percentual (%)</option>
            <option value="fixed">Valor fixo (R$)</option>
          </select>
        </label>
        <Field label="Valor" name="value" required inputMode="decimal" />
        <Field label="Pedido mínimo (R$)" name="minOrder" inputMode="decimal" />
        <Field label="Limite de usos" name="usageLimit" inputMode="numeric" />
        <Field label="Válido até" name="validUntil" type="date" />
        <button type="submit" className={primaryButton}>
          Criar cupom
        </button>
      </ActionForm>
      <ul className="divide-y divide-border text-sm">
        {coupons.map((coupon) => (
          <li key={coupon.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <strong>{coupon.code}</strong> ·{" "}
              {coupon.type === "percent" ? `${(coupon.percentBps ?? 0) / 100}%` : formatMoney(coupon.amountCents ?? 0)} ·{" "}
              {coupon.usageCount}
              {coupon.usageLimit !== null && ` de ${coupon.usageLimit}`} uso(s)
              {coupon.validUntil && ` · até ${coupon.validUntil.split("-").reverse().join("/")}`}
              {!coupon.active && " · desativado"}
            </span>
            <ActionForm action={toggleAction}>
              <input type="hidden" name="id" value={coupon.id} />
              <input type="hidden" name="active" value={String(!coupon.active)} />
              <button type="submit" className={secondaryButton}>
                {coupon.active ? "Desativar" : "Ativar"}
              </button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </div>
  );
}
