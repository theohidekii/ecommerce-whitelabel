"use client";

import { usePathname } from "next/navigation";

/** Botão flutuante. Fora do painel e do checkout, onde atrapalharia. */
export function WhatsappButton({ href }: { href: string }) {
  const path = usePathname();
  if (/^\/(admin|checkout|entrar)(\/|$)/.test(path)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar no WhatsApp"
      className="fixed right-4 bottom-4 z-40 flex size-14 items-center justify-center rounded-full bg-[#25d366] text-white shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-8" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3.5 20.5 5 16.2A8.5 8.5 0 1 1 8 19z" strokeLinejoin="round" />
        <path
          d="M9 8.5c.3-.6.9-.6 1.2 0l.7 1.6c.1.3-.4.9-.6 1.1.7 1.3 1.700 2.3 3.100 3l1-1c.2-.2 1.6.6 1.8.8.3.4-.3 1.500-1.400 1.700-2.700.4-6.400-3.100-6.400-5.400 0-.8.3-1.400.6-1.800Z"
          fill="currentColor"
          stroke="none"
        />
      </svg>
    </a>
  );
}
