"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { payCardAction } from "./actions";

type Brick = { unmount: () => void };
type CardData = { token: string; payment_method_id: string; installments: number; issuer_id?: string };

declare global {
  interface Window {
    MercadoPago?: new (
      publicKey: string,
      options: { locale: string },
    ) => {
      bricks: () => { create: (type: string, element: string, settings: unknown) => Promise<Brick> };
    };
  }
}

/**
 * Formulário de cartão do próprio Mercado Pago: os dados do cartão vão direto
 * para ele, e a loja recebe só um token.
 */
export function CardForm({ publicKey, token, amountCents }: { publicKey: string; token: string; amountCents: number }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!ready || !window.MercadoPago) return;
    let brick: Brick | undefined;
    let removed = false;
    const mercadoPago = new window.MercadoPago(publicKey, { locale: "pt-BR" });
    void mercadoPago
      .bricks()
      .create("cardPayment", "card-brick", {
        initialization: { amount: amountCents / 100 },
        callbacks: {
          onReady: () => {},
          onError: () => setError("Não foi possível carregar o formulário de cartão."),
          onSubmit: async (data: CardData) => {
            setError("");
            const result = await payCardAction(token, {
              token: data.token,
              paymentMethodId: data.payment_method_id,
              installments: data.installments,
              ...(data.issuer_id ? { issuerId: data.issuer_id } : {}),
            });
            if (result.error) {
              setError(result.error);
              throw new Error(result.error);
            }
          },
        },
      })
      .then((created) => {
        if (removed) created.unmount();
        else brick = created;
      });
    return () => {
      removed = true;
      brick?.unmount();
    };
  }, [ready, publicKey, token, amountCents]);

  return (
    <div className="space-y-3">
      <Script src="https://sdk.mercadopago.com/js/v2" onReady={() => setReady(true)} />
      <div id="card-brick" />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
