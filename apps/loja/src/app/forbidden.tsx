import Link from "next/link";

export default function Forbidden() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Sem permissão</h1>
      <p className="text-muted-foreground">Sua conta não tem acesso a esta área.</p>
      <Link href="/admin" className="underline">
        Voltar ao painel
      </Link>
    </div>
  );
}
