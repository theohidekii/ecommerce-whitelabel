"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { field } from "./ui";

type Suggestion = { slug: string; name: string; price: string };

/** Busca do topo. Sem JavaScript, o formulário continua levando à listagem. */
export function SearchBox() {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const router = useRouter();
  const pathname = usePathname();

  // Mudou de página: a lista fecha.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    setActive(-1);
    if (text.trim().length < 2) return setFound([]);
    const abort = new AbortController();
    // Espera a pessoa parar de digitar.
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/busca?q=${encodeURIComponent(text.trim())}`, { signal: abort.signal });
        if (response.ok) setFound(await response.json());
      } catch {
        // Sugestão é um extra: sem ela, a busca normal continua.
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [text]);

  const visible = open && found.length > 0;

  return (
    <form
      action="/produtos"
      role="search"
      className="relative order-last w-full md:order-none md:w-64"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <input
        type="search"
        name="busca"
        value={text}
        maxLength={100}
        autoComplete="off"
        placeholder="Buscar produtos"
        aria-label="Buscar produtos"
        role="combobox"
        aria-expanded={visible}
        aria-controls="sugestoes"
        aria-activedescendant={visible && active >= 0 ? `sugestao-${active}` : undefined}
        className={field}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") return setOpen(false);
          if (!visible) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((current) => ((current + step + 1 + found.length + 1) % (found.length + 1)) - 1);
          }
          const chosen = found[active];
          if (event.key === "Enter" && chosen) {
            event.preventDefault();
            setOpen(false);
            router.push(`/produto/${chosen.slug}`);
          }
        }}
      />
      {visible && (
        <ul
          id="sugestoes"
          role="listbox"
          className="absolute inset-x-0 z-50 mt-1 overflow-hidden rounded-md border border-border bg-background shadow-lg"
        >
          {found.map((item, index) => (
            <li key={item.slug} id={`sugestao-${index}`} role="option" aria-selected={index === active}>
              <Link
                href={`/produto/${item.slug}`}
                onClick={() => setOpen(false)}
                className={`flex justify-between gap-3 px-3 py-2 hover:bg-muted ${index === active ? "bg-muted" : ""}`}
              >
                <span>{item.name}</span>
                <span className="text-sm text-muted-foreground">{item.price}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
