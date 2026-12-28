import { can, type Area } from "@skale/core";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getUser } from "@/lib/auth";
import { logoutAction } from "../entrar/actions";

export const metadata: Metadata = { title: "Painel", robots: { index: false } };

const sections: { href: string; label: string; area: Area }[] = [
  { href: "/admin", label: "Resumo", area: "panel" },
  { href: "/admin/pedidos", label: "Pedidos", area: "orders" },
  { href: "/admin/relatorios", label: "Relatórios", area: "settings" },
  { href: "/admin/trocas", label: "Trocas", area: "orders" },
  { href: "/admin/avaliacoes", label: "Avaliações", area: "catalog" },
  { href: "/admin/produtos", label: "Produtos", area: "catalog" },
  { href: "/admin/planilhas", label: "Planilhas", area: "catalog" },
  { href: "/admin/categorias", label: "Categorias", area: "catalog" },
  { href: "/admin/cupons", label: "Cupons", area: "coupons" },
  { href: "/admin/vitrine", label: "Vitrine", area: "settings" },
  { href: "/admin/transportadoras", label: "Transportadoras", area: "settings" },
  { href: "/admin/configuracoes", label: "Configurações", area: "settings" },
  { href: "/admin/usuarios", label: "Equipe", area: "users" },
];

// O layout só monta o menu. Cada página e ação confere a própria permissão.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getUser();
  return (
    <div className="space-y-6">
      {user && (
        <nav aria-label="Painel" className="flex flex-wrap items-center gap-4 border-b border-border pb-3 text-sm">
          {sections
            .filter((section) => can(user, section.area))
            .map((section) => (
              <Link key={section.href} href={section.href} className="font-medium hover:underline">
                {section.label}
              </Link>
            ))}
          <span className="ml-auto text-muted-foreground">{user.name}</span>
          <Link href="/admin/seguranca" className="hover:underline">
            Segundo fator
          </Link>
          <Link href="/admin/senha" className="hover:underline">
            Senha
          </Link>
          <form action={logoutAction}>
            <button type="submit" className="underline">
              Sair
            </button>
          </form>
        </nav>
      )}
      {children}
    </div>
  );
}
