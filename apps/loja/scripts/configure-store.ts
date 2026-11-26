/**
 * Grava a configuração da loja a partir de um JSON:
 *   pnpm store:configure caminho/loja.json
 * Só as chaves presentes no arquivo são alteradas. Qualquer erro cancela tudo.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateStoreSettings } from "@skale/core";
import { createDb } from "@skale/db/client";
import { saveStoreSettings } from "@skale/db/settings";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const [file] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!file) throw new Error("Uso: pnpm store:configure caminho/loja.json");
if (!process.env.DATABASE_URL) throw new Error("Defina DATABASE_URL (veja .env.example)");

// INIT_CWD é a pasta onde o pnpm foi chamado.
const source = path.resolve(process.env.INIT_CWD ?? process.cwd(), file);
const input: unknown = JSON.parse(readFileSync(source, "utf8"));
if (typeof input !== "object" || input === null || Array.isArray(input)) {
  throw new Error("O arquivo precisa conter um objeto { chave: valor }");
}
const rows = validateStoreSettings(input as Record<string, unknown>);

const db = createDb(process.env.DATABASE_URL);
try {
  await saveStoreSettings(db, rows);
  console.log(`${rows.length} configurações gravadas.`);
} finally {
  await db.$client.end();
}
