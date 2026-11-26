import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Página não encontrada</h1>
      <p className="text-muted-foreground">O endereço não existe ou o produto saiu de linha.</p>
      <Link href="/produtos" className="inline-block rounded-md bg-primary px-4 py-2 text-primary-foreground">
        Ver produtos
      </Link>
    </div>
  );
}
