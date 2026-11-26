/**
 * Envia fotos de um produto para o R2, na ordem informada. A primeira foto de um
 * produto sem imagens vira a capa.
 *   pnpm product:images <slug-do-produto> foto1.jpg foto2.png
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectImageType } from "@skale/core";
import { addProductImage, findProductId } from "@skale/db/catalog";
import { createDb } from "@skale/db/client";
import { createR2Storage, r2ConfigFromEnv } from "@skale/integracoes";

const MAX_BYTES = 10 * 1024 * 1024;

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const [slug, ...files] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!slug || files.length === 0) throw new Error("Uso: pnpm product:images <slug-do-produto> foto1.jpg ...");
if (!process.env.DATABASE_URL) throw new Error("Defina DATABASE_URL (veja .env.example)");
const storage = createR2Storage(r2ConfigFromEnv(process.env));

// Confere todos os arquivos antes de enviar o primeiro.
const images = files.map((file) => {
  // INIT_CWD é a pasta onde o pnpm foi chamado.
  const bytes = new Uint8Array(readFileSync(path.resolve(process.env.INIT_CWD ?? process.cwd(), file)));
  const type = detectImageType(bytes);
  if (!type) throw new Error(`${file}: use JPEG, PNG ou WebP`);
  if (bytes.length > MAX_BYTES) throw new Error(`${file}: o limite é de 10 MB`);
  return { file, bytes, type };
});

const db = createDb(process.env.DATABASE_URL);
try {
  const productId = await findProductId(db, slug);
  if (productId === null) throw new Error(`Produto não encontrado: ${slug}`);

  for (const { file, bytes, type } of images) {
    const storageKey = `products/${productId}/${randomUUID()}.${type.extension}`;
    await storage.put(storageKey, bytes, type.contentType);
    try {
      await addProductImage(db, { productId, storageKey, altText: null });
    } catch (error) {
      await storage.delete(storageKey);
      throw error;
    }
    console.log(`Enviada: ${file}`);
  }
} finally {
  await db.$client.end();
}
