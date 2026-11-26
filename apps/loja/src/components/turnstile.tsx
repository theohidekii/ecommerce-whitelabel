"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: { sitekey: string }) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

/**
 * Verificação do Cloudflare. Preenche o campo `cf-turnstile-response` do
 * formulário. `attempt` muda a cada envio: o token só vale uma vez.
 */
export function Turnstile({ siteKey, attempt }: { siteKey: string | undefined; attempt?: unknown }) {
  const element = useRef<HTMLDivElement>(null);
  const widget = useRef<string>(undefined);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ready || !siteKey || !element.current || !window.turnstile) return;
    const id = window.turnstile.render(element.current, { sitekey: siteKey });
    widget.current = id;
    return () => window.turnstile?.remove(id);
  }, [ready, siteKey]);

  useEffect(() => {
    if (widget.current) window.turnstile?.reset(widget.current);
  }, [attempt]);

  if (!siteKey) return null;
  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => setReady(true)}
      />
      <div ref={element} />
    </>
  );
}
