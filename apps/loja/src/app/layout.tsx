import {
  CONSENT_COOKIE,
  isDarkColor,
  legalIdentification,
  legalPages,
  parseConsent,
  themeCssVariables,
  whatsappLink,
} from "@skale/core";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import { countCartItems } from "@skale/db/cart";
import skaleOnDark from "@/assets/skale-ai-horizontal-fundo-escuro.svg";
import skaleOnLight from "@/assets/skale-ai-horizontal-fundo-claro.svg";
import { CookieConsent } from "@/components/cookie-consent";
import { SearchBox } from "@/components/search-box";
import { WhatsappButton } from "@/components/whatsapp-button";
import { getCartToken } from "@/lib/cart";
import { accountsEnabled, getCustomer } from "@/lib/customer";
import { getDb } from "@/lib/db";
import { getStoreConfig } from "@/lib/store-config";
import "./globals.css";

// A loja é lida do banco do cliente em tempo de execução; o build não precisa de banco.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { name, domain, faviconUrl } = await getStoreConfig();
  return {
    ...(faviconUrl ? { icons: { icon: faviconUrl, apple: faviconUrl } } : {}),
    title: { default: name, template: `%s | ${name}` },
    ...(domain && URL.canParse(`https://${domain}`) ? { metadataBase: new URL(`https://${domain}`) } : {}),
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const store = await getStoreConfig();
  const cartItems = await countCartItems(getDb(), await getCartToken());
  const { email, phone, whatsapp, address } = store.contact;
  const identification = legalIdentification(store);
  const customer = await getCustomer();
  const consent = parseConsent((await cookies()).get(CONSENT_COOKIE)?.value);
  // O fundo do rodapé vem do tema da loja: usa a versão do logo que aparece sobre ele.
  const skaleLogo = isDarkColor(store.theme.muted) ? skaleOnDark : skaleOnLight;
  const contacts = [
    email && { label: "E-mail", value: email },
    phone && { label: "Telefone", value: phone },
    whatsapp && { label: "WhatsApp", value: whatsapp },
    address && { label: "Endereço", value: address },
  ].filter((contact) => !!contact);

  return (
    <html lang="pt-BR" style={themeCssVariables(store.theme) as CSSProperties}>
      <body className="flex min-h-dvh flex-col antialiased">
        <header className="border-b border-border">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
            <Link href="/" className="flex items-center gap-3 text-lg font-semibold">
              {store.logoUrl ? (
                // <img> comum: a URL vem do banco e pode ser de qualquer host.
                <img src={store.logoUrl} alt={store.name} className="h-10 w-auto" />
              ) : (
                store.name
              )}
            </Link>
            <SearchBox />
            <nav aria-label="Principal" className="flex gap-6">
              <Link href="/produtos" className="font-medium hover:underline">
                Produtos
              </Link>
              {customer && (
                <Link href="/conta/desejos" className="font-medium hover:underline">
                  Desejos
                </Link>
              )}
              {(customer || accountsEnabled(store)) && (
                <Link href={customer ? "/conta" : "/conta/entrar"} className="font-medium hover:underline">
                  {customer ? "Minha conta" : "Entrar"}
                </Link>
              )}
              <Link href="/carrinho" className="font-medium hover:underline">
                Carrinho{cartItems > 0 && ` (${cartItems})`}
              </Link>
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">{children}</main>

        {whatsappLink(whatsapp) && <WhatsappButton href={whatsappLink(whatsapp)!} />}

        <footer className="border-t border-border bg-muted text-sm text-muted-foreground">
          <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="font-semibold text-foreground">{store.name}</p>
              {store.footerText && <p className="whitespace-pre-line">{store.footerText}</p>}
              {identification && <p>{identification}</p>}
            </div>
            {contacts.length > 0 && (
              <dl className="space-y-1">
                {contacts.map(({ label, value }) => (
                  <div key={label} className="flex gap-2">
                    <dt className="font-medium text-foreground">{label}:</dt>
                    <dd className="break-all">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <nav aria-label="Informações legais" className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-6 gap-y-2 px-4 pb-8">
            <Link href="/meu-pedido" className="hover:underline">
              Achar meu pedido
            </Link>
            {Object.values(legalPages).map((page) => (
              <Link key={page.path} href={page.path} className="hover:underline">
                {page.title}
              </Link>
            ))}
            <CookieConsent ids={store.analytics} initial={consent} />
          </nav>
          <div className="border-t border-border">
            <p className="mx-auto flex w-full max-w-6xl items-center justify-center gap-2 px-4 py-4">
              Feito por
              <img src={skaleLogo.src} alt="Skale" width={96} height={24} className="h-6 w-auto" />
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
