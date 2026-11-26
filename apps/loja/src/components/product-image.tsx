import { imageUrl } from "@/lib/catalog";

/** Foto quadrada do produto; sem foto (ou sem R2 configurado), um espaço neutro. */
export function ProductImage({ storageKey, alt }: { storageKey: string | null; alt: string }) {
  const url = imageUrl(storageKey);
  return (
    <div className="aspect-square overflow-hidden rounded-md bg-muted">
      {url ? (
        // <img> comum: o endereço do R2 muda de cliente para cliente.
        <img src={url} alt={alt} loading="lazy" className="size-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-sm text-muted-foreground">Sem foto</div>
      )}
    </div>
  );
}
