"use client";

import { useState, useTransition } from "react";
import { field, secondaryButton } from "./ui";

export type Estimate = { error: string } | { options: { id: string; name: string; description: string; cents: number }[] };

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "Calcular frete" antes do checkout. O valor vale para o que está na tela agora. */
export function ShippingEstimate({ quote }: { quote: (zip: string) => Promise<Estimate> }) {
  const [zip, setZip] = useState("");
  const [result, setResult] = useState<Estimate | null>(null);
  const [pending, start] = useTransition();
  const submit = () => start(async () => setResult(await quote(zip)));

  return (
    <div className="space-y-2 text-sm">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <label className="space-y-1">
          <span className="block font-medium">Calcular frete</span>
          <input
            value={zip}
            onChange={(event) => {
              setZip(event.target.value);
              setResult(null);
            }}
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="CEP"
            maxLength={9}
            required
            className={`${field} w-36!`}
          />
        </label>
        <button type="submit" disabled={pending} className={secondaryButton}>
          {pending ? "Calculando..." : "Calcular"}
        </button>
      </form>
      <div aria-live="polite">
        {result && "error" in result && <p className="text-red-700">{result.error}</p>}
        {result && "options" in result && result.options.length === 0 && <p>Não há entrega para este CEP. Fale com a loja.</p>}
        {result && "options" in result && result.options.length > 0 && (
          <ul className="divide-y divide-border border-y border-border">
            {result.options.map((option) => (
              <li key={option.id} className="flex justify-between gap-3 py-2">
                <span>
                  <span className="font-medium">{option.name}</span>
                  <span className="block text-muted-foreground">{option.description}</span>
                </span>
                <span>{option.cents === 0 ? "Grátis" : money.format(option.cents / 100)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
