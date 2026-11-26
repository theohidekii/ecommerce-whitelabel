"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Turnstile } from "@/components/turnstile";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { placeOrderAction, quoteAction, type CheckoutState, type ShippingOption } from "./actions";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const format = (cents: number) => money.format(cents / 100);

type Address = { street: string; number: string; complement: string; district: string; city: string; state: string };
const emptyAddress: Address = { street: "", number: "", complement: "", district: "", city: "", state: "" };

export type CheckoutAccount = {
  name: string;
  email: string;
  addresses: (Address & { id: number; zipCode: string })[];
};

export function CheckoutForm({
  turnstileSiteKey,
  account,
}: {
  turnstileSiteKey: string | undefined;
  account: CheckoutAccount | null;
}) {
  const latest = account?.addresses[0];
  const addressOf = (saved: CheckoutAccount["addresses"][number]): Address => {
    const { street, number, complement, district, city, state } = saved;
    return { street, number, complement, district, city, state };
  };
  const [state, submit, sending] = useActionState<CheckoutState, FormData>(placeOrderAction, {});
  // Campos controlados: o envio com erro não apaga o que foi digitado.
  const [values, setValues] = useState({
    name: account?.name ?? "",
    email: account?.email ?? "",
    phone: "",
    cpf: "",
    zipCode: latest?.zipCode ?? "",
  });
  const [address, setAddress] = useState(latest ? addressOf(latest) : emptyAddress);
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const [shippingId, setShippingId] = useState("");
  const [method, setMethod] = useState<"pix" | "card">("pix");
  const [quoteError, setQuoteError] = useState("");
  const [quoting, startQuote] = useTransition();

  const quote = () =>
    startQuote(async () => {
      const result = await quoteAction(values.zipCode);
      if ("error" in result) {
        setOptions(null);
        setQuoteError(result.error ?? "");
        return;
      }
      setQuoteError(result.options.length === 0 ? "Não há entrega disponível para este CEP. Fale com a loja." : "");
      setOptions(result.options);
      setShippingId(result.options[0]?.id ?? "");
      const found = result.address;
      if (found) setAddress((current) => ({ ...current, ...found }));
    });

  const selected = options?.find((option) => option.id === shippingId);

  const input = (
    label: string,
    name: string,
    value: string,
    onChange: (value: string) => void,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <input
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={field}
        required
        {...props}
      />
      {state.fields?.[name] && <span className="block text-sm text-red-700">{state.fields[name]}</span>}
    </label>
  );
  const person = (label: string, name: keyof typeof values, props: React.InputHTMLAttributes<HTMLInputElement>) =>
    input(label, name, values[name], (value) => setValues((current) => ({ ...current, [name]: value })), props);
  const place = (label: string, name: keyof Address, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    input(label, name, address[name], (value) => setAddress((current) => ({ ...current, [name]: value })), props);

  return (
    <form action={submit} className="max-w-2xl space-y-8">
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-lg font-semibold">Seus dados</legend>
        {person("Nome completo", "name", { autoComplete: "name" })}
        {person("E-mail", "email", { type: "email", autoComplete: "email", readOnly: !!account })}
        {person("Telefone", "phone", { type: "tel", autoComplete: "tel" })}
        {person("CPF", "cpf", { inputMode: "numeric" })}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-3 text-lg font-semibold">Entrega</legend>
        {account && account.addresses.length > 1 && (
          <label className="block space-y-1">
            <span className="text-sm font-medium">Endereço salvo</span>
            <select
              className={field}
              defaultValue={latest?.id}
              onChange={(event) => {
                const saved = account.addresses.find((entry) => String(entry.id) === event.target.value);
                if (!saved) return;
                setAddress(addressOf(saved));
                setValues((current) => ({ ...current, zipCode: saved.zipCode }));
                setOptions(null);
              }}
            >
              {account.addresses.map((saved) => (
                <option key={saved.id} value={saved.id}>
                  {saved.street}, {saved.number} · {saved.city}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex items-end gap-3">
          <div className="w-48">
            {input(
              "CEP",
              "zipCode",
              values.zipCode,
              (zipCode) => {
                setValues((current) => ({ ...current, zipCode }));
                // Outro CEP, outro preço.
                setOptions(null);
              },
              {
                autoComplete: "postal-code",
                inputMode: "numeric",
                onKeyDown: (event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  quote();
                },
              },
            )}
          </div>
          <button type="button" onClick={quote} disabled={quoting} className={secondaryButton}>
            {quoting ? "Calculando..." : "Calcular frete"}
          </button>
        </div>
        {quoteError && (
          <p role="alert" className="text-sm text-red-700">
            {quoteError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {place("Rua", "street", { autoComplete: "address-line1" })}
          {place("Número", "number")}
          {place("Complemento", "complement", { required: false })}
          {place("Bairro", "district")}
          {place("Cidade", "city", { autoComplete: "address-level2" })}
          {place("UF", "state", { maxLength: 2, autoComplete: "address-level1" })}
        </div>
        {options?.map((option) => (
          <label key={option.id} className="flex items-start gap-3 rounded-md border border-border p-3">
            <input
              type="radio"
              name="shippingId"
              value={option.id}
              checked={shippingId === option.id}
              onChange={() => setShippingId(option.id)}
              className="mt-1"
            />
            <span className="flex-1">
              <span className="font-medium">{option.name}</span>
              <span className="block text-sm text-muted-foreground">{option.description}</span>
            </span>
            <span>{option.cents === 0 ? "Grátis" : format(option.cents)}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-3 text-lg font-semibold">Pagamento</legend>
        {(["pix", "card"] as const).map((value) => (
          <label key={value} className="flex items-center gap-3 rounded-md border border-border p-3">
            <input
              type="radio"
              name="paymentMethod"
              value={value}
              checked={method === value}
              onChange={() => setMethod(value)}
            />
            <span className="flex-1 font-medium">{value === "pix" ? "PIX" : "Cartão de crédito"}</span>
            {selected && <span>{format(value === "pix" ? selected.pixTotalCents : selected.cardTotalCents)}</span>}
          </label>
        ))}
      </fieldset>

      {state.error && (
        <p role="alert" className="text-red-700">
          {state.error}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Ao fechar o pedido, você concorda com os{" "}
        <Link href="/termos" target="_blank" className="underline">
          Termos de compra
        </Link>{" "}
        e declara ter lido a{" "}
        <Link href="/privacidade" target="_blank" className="underline">
          Política de privacidade
        </Link>
        . Você pode desistir em até 7 dias após o recebimento (
        <Link href="/trocas-e-devolucoes" target="_blank" className="underline">
          trocas e devoluções
        </Link>
        ).
      </p>
      <Turnstile siteKey={turnstileSiteKey} attempt={state} />
      <button type="submit" disabled={sending || !selected} className={primaryButton}>
        {sending ? "Enviando..." : method === "pix" ? "Fechar pedido e gerar PIX" : "Fechar pedido e pagar"}
      </button>
      {!selected && <p className="text-sm text-muted-foreground">Calcule o frete para continuar.</p>}
    </form>
  );
}
