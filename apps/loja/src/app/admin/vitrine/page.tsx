import { randomUUID } from "node:crypto";
import { detectImageType, publicImageUrl, validateStoreSettings, type Banner, type Showcase } from "@skale/core";
import { AdminError } from "@skale/db/admin";
import { listCategories } from "@skale/db/catalog";
import { saveStoreSettings } from "@skale/db/settings";
import { createR2Storage, r2ConfigFromEnv } from "@skale/integracoes";
import type { Metadata } from "next";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Field } from "@/components/inputs";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getStoreConfig, resetStoreConfig } from "@/lib/store-config";

export const metadata: Metadata = { title: "Vitrine" };

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const sources: Record<Showcase["source"], string> = {
  featured: "Destaques",
  newest: "Novidades",
  sale: "Promoções",
  category: "Uma categoria",
};

async function save(key: "home.banners" | "home.showcases", value: unknown[]) {
  let rows;
  try {
    rows = validateStoreSettings({ [key]: value });
  } catch {
    throw new AdminError(
      "Confira os campos. Imagem e link precisam começar com https:// ou com / (uma página da própria loja); a quantidade vai de 1 a 12.",
    );
  }
  await saveStoreSettings(getDb(), rows);
  resetStoreConfig();
}

/** Envia a imagem ao armazenamento, ou usa o endereço informado. */
async function bannerImage(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fields(form).optional("image") ?? "";
  if (file.size > MAX_IMAGE_BYTES) throw new AdminError("O limite é de 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectImageType(bytes);
  if (!type) throw new AdminError("Use JPEG, PNG ou WebP.");
  const key = `home/${randomUUID()}.${type.extension}`;
  const url = publicImageUrl(process.env.R2_PUBLIC_URL, key);
  if (!url) throw new AdminError("Configure o armazenamento de fotos (R2) ou informe o endereço da imagem.");
  let storage;
  try {
    storage = createR2Storage(r2ConfigFromEnv(process.env));
  } catch (error) {
    throw new AdminError(error instanceof Error ? error.message : "Armazenamento não configurado.");
  }
  await storage.put(key, bytes, type.contentType);
  return url;
}

async function bannerAction(_state: ActionState, form: FormData) {
  "use server";
  await requireUser("settings");
  return attempt(async () => {
    const read = fields(form);
    const banners: Banner[] = [...(await getStoreConfig()).banners];
    const intent = read.text("intent");
    const index = Number(form.get("index"));
    if (intent === "remove") banners.splice(index, 1);
    else if (intent === "up" && index > 0) banners.splice(index - 1, 0, ...banners.splice(index, 1));
    else if (intent === "add") {
      if (banners.length >= 5) throw new AdminError("A vitrine aceita até 5 banners.");
      const text = read.optional("text");
      const button = read.optional("button");
      banners.push({
        image: await bannerImage(form),
        title: read.text("title"),
        link: read.text("link"),
        ...(text ? { text } : {}),
        ...(button ? { button } : {}),
      });
    }
    await save("home.banners", banners);
  });
}

async function showcaseAction(_state: ActionState, form: FormData) {
  "use server";
  await requireUser("settings");
  return attempt(async () => {
    const read = fields(form);
    const showcases: unknown[] = [...(await getStoreConfig()).showcases];
    const intent = read.text("intent");
    const index = Number(form.get("index"));
    if (intent === "remove") showcases.splice(index, 1);
    else if (intent === "up" && index > 0) showcases.splice(index - 1, 0, ...showcases.splice(index, 1));
    else if (intent === "add") {
      const source = read.text("source");
      const category = read.optional("category");
      if (source === "category" && !category) throw new AdminError("Escolha a categoria.");
      showcases.push({
        title: read.text("title"),
        source,
        category: source === "category" ? category : null,
        limit: read.integer("limit", "Quantidade"),
      });
    }
    await save("home.showcases", showcases);
  });
}

function RowActions({ index, action }: { index: number; action: typeof bannerAction }) {
  return (
    <ActionForm action={action} className="flex gap-2">
      <input type="hidden" name="index" value={index} />
      {index > 0 && (
        <button type="submit" name="intent" value="up" className={secondaryButton}>
          Subir
        </button>
      )}
      <button type="submit" name="intent" value="remove" className={secondaryButton}>
        Remover
      </button>
    </ActionForm>
  );
}

export default async function StorefrontAdmin() {
  await requireUser("settings");
  const [store, categories] = await Promise.all([getStoreConfig(), listCategories(getDb())]);

  return (
    <div className="max-w-2xl space-y-10">
      <h1 className="text-2xl font-semibold">Vitrine</h1>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Banners da página inicial</h2>
        <ul className="divide-y divide-border border-y border-border">
          {store.banners.map((banner, index) => (
            <li key={index} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <img src={banner.image} alt="" className="h-14 w-24 rounded object-cover" />
              <span className="flex-1">
                <span className="block font-medium">{banner.title}</span>
                <span className="break-all text-muted-foreground">{banner.link}</span>
              </span>
              <RowActions index={index} action={bannerAction} />
            </li>
          ))}
          {store.banners.length === 0 && <li className="py-3 text-sm">Nenhum banner.</li>}
        </ul>
        <ActionForm action={bannerAction} className="space-y-3">
          <Field label="Imagem (JPEG, PNG ou WebP, deitada)" name="file" type="file" accept="image/jpeg,image/png,image/webp" />
          <Field label="Ou o endereço da imagem" name="image" placeholder="https://... ou /arquivo.jpg" />
          <Field label="Título" name="title" required maxLength={80} />
          <Field label="Texto (opcional)" name="text" maxLength={200} />
          <Field label="Para onde leva" name="link" required placeholder="/produtos?categoria=..." />
          <Field label="Texto do botão (opcional)" name="button" maxLength={30} />
          <button type="submit" name="intent" value="add" className={primaryButton}>
            Adicionar banner
          </button>
        </ActionForm>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Faixas de produtos</h2>
        <ul className="divide-y divide-border border-y border-border">
          {store.showcases.map((showcase, index) => (
            <li key={index} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <span className="flex-1">
                <span className="block font-medium">{showcase.title}</span>
                <span className="text-muted-foreground">
                  {sources[showcase.source]}
                  {showcase.category && ` (${showcase.category})`} · até {showcase.limit}
                </span>
              </span>
              <RowActions index={index} action={showcaseAction} />
            </li>
          ))}
          {store.showcases.length === 0 && <li className="py-3 text-sm">Nenhuma faixa.</li>}
        </ul>
        <ActionForm action={showcaseAction} className="space-y-3">
          <Field label="Título" name="title" required maxLength={60} />
          <label className="block space-y-1">
            <span className="text-sm font-medium">O que mostrar</span>
            <select name="source" className={field}>
              {Object.entries(sources).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium">Categoria (só para &quot;Uma categoria&quot;)</span>
            <select name="category" className={field}>
              <option value="">—</option>
              {categories.map((category) => (
                <option key={category.slug} value={category.slug}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <Field label="Quantidade de produtos (1 a 12)" name="limit" inputMode="numeric" required defaultValue={4} />
          <button type="submit" name="intent" value="add" className={primaryButton}>
            Adicionar faixa
          </button>
        </ActionForm>
      </section>
    </div>
  );
}
