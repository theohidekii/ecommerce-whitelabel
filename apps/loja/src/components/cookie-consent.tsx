"use client";

import {
  CONSENT_COOKIE,
  consentCategories,
  ecommerceEvent,
  isPrivatePath,
  needsConsentAnswer,
  serializeConsent,
  type AnalyticsConfig,
  type Consent,
  type ConsentCategory,
  type TrackedLine,
} from "@skale/core";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { primaryButton } from "@/components/ui";
import { ADDED_COOKIE } from "@/lib/tracking-cookies";
import { sendEarlyEvents, startTracker, track } from "@/lib/tracking-client";

const SIX_MONTHS = 60 * 60 * 24 * 180;

const texts: Record<ConsentCategory, [title: string, description: string]> = {
  analytics: ["Análise de audiência", "Google Analytics: mostra à loja o que é visitado e comprado."],
  marketing: ["Publicidade", "Pixel da Meta: mede anúncios no Facebook e no Instagram."],
};

function writeCookie(name: string, value: string, maxAge: number, domain = "") {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${name}=${value}; path=/; max-age=${maxAge}; samesite=lax${secure}${domain}`;
}

/** Apaga os cookies que o Google e o Meta gravaram neste site. */
function removeTrackingCookies() {
  const parts = location.hostname.split(".");
  const domains = ["", ...parts.map((_, index) => `; domain=.${parts.slice(index).join(".")}`)];
  for (const entry of document.cookie.split("; ")) {
    const name = entry.split("=")[0]!;
    if (/^(_ga|_gid|_gat|_gcl|_fbp|_fbc)/.test(name)) domains.forEach((domain) => writeCookie(name, "", 0, domain));
  }
}

/** O servidor avisa por um cookie de vida curta que um item entrou no carrinho. */
function takeAddedItem(): TrackedLine | null {
  const found = document.cookie.split("; ").find((entry) => entry.startsWith(`${ADDED_COOKIE}=`));
  if (!found) return null;
  writeCookie(ADDED_COOKIE, "", 0);
  try {
    return JSON.parse(decodeURIComponent(found.slice(ADDED_COOKIE.length + 1))) as TrackedLine;
  } catch {
    return null;
  }
}

/** Link do rodapé, aviso de cookies e medição de páginas. */
export function CookieConsent({ ids, initial }: { ids: AnalyticsConfig; initial: Consent }) {
  const categories = consentCategories(ids);
  const [consent, setConsent] = useState(initial);
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [draft, setDraft] = useState<Consent>(initial);
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    if (categories.length === 0) return;
    const tracker = startTracker(ids);
    tracker.update(consent);
    tracker.page();
    sendEarlyEvents();
    const added = takeAddedItem();
    if (added) track(ecommerceEvent("add_to_cart", [added]));
    // Os identificadores só mudam com uma nova carga da página.
  }, [consent, pathname, search]);

  if (categories.length === 0) return null;

  function save(next: Consent) {
    const withdrawn = categories.some((category) => consent[category] && !next[category]);
    writeCookie(CONSENT_COOKIE, serializeConsent(next), SIX_MONTHS);
    setOpen(false);
    setChoosing(false);
    if (withdrawn) {
      // Um script já carregado só some recarregando.
      removeTrackingCookies();
      location.reload();
      return;
    }
    setConsent(next);
    setDraft(next);
  }
  const answerAll = (value: boolean) => save(Object.fromEntries(categories.map((category) => [category, value])));

  const visible = open || (!isPrivatePath(pathname) && needsConsentAnswer(consent, categories));
  // Aceitar e recusar com o mesmo destaque: a escolha precisa ser livre.
  const choice = `${primaryButton} text-sm`;

  return (
    <>
      <button
        type="button"
        className="hover:underline"
        onClick={() => {
          setOpen(true);
          setChoosing(true);
        }}
      >
        Preferências de cookies
      </button>
      {visible && (
        <section
          aria-label="Cookies"
          className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto border-t border-border bg-background text-foreground shadow-lg"
        >
          <div className="mx-auto w-full max-w-6xl space-y-3 px-4 py-4">
            <p className="max-w-prose text-sm">
              Usamos cookies necessários para a loja funcionar. Com a sua autorização, usamos outros para medir visitas e
              anúncios. Veja a{" "}
              <Link href="/privacidade" className="underline">
                Política de privacidade
              </Link>
              .
            </p>
            {choosing && (
              <ul className="space-y-2 text-sm">
                <li className="flex gap-3">
                  <input type="checkbox" checked disabled aria-label="Necessários" className="mt-1" />
                  <span>
                    <span className="block font-medium">Necessários (sempre ativos)</span>
                    Carrinho, pagamento, segurança e esta escolha.
                  </span>
                </li>
                {categories.map((category) => (
                  <li key={category}>
                    <label className="flex gap-3">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={draft[category] ?? false}
                        onChange={(event) => setDraft({ ...draft, [category]: event.target.checked })}
                      />
                      <span>
                        <span className="block font-medium">{texts[category][0]}</span>
                        {texts[category][1]}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="button" className={choice} onClick={() => answerAll(true)}>
                Aceitar todos
              </button>
              <button type="button" className={choice} onClick={() => answerAll(false)}>
                Recusar opcionais
              </button>
              {choosing ? (
                <button
                  type="button"
                  className={choice}
                  onClick={() => save(Object.fromEntries(categories.map((c) => [c, draft[c] ?? false])))}
                >
                  Salvar escolha
                </button>
              ) : (
                <button type="button" className="text-sm underline" onClick={() => setChoosing(true)}>
                  Escolher
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
