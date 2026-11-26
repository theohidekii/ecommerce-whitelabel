/**
 * Cópia do banco com `pg_dump` (precisa estar instalado, na mesma versão do
 * servidor ou mais nova). Grava em `backups/` e, se `R2_BACKUP_BUCKET` estiver
 * definido, envia para esse bucket PRIVADO. Agende uma vez por dia no servidor.
 *   pnpm backup
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createR2Storage, r2ConfigFromEnv } from "@skale/integracoes";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Defina DATABASE_URL (veja .env.example)");
const target = new URL(url);
const database = decodeURIComponent(target.pathname.slice(1));

const bucket = process.env.R2_BACKUP_BUCKET;
// O bucket das fotos é público; uma cópia do banco ali exporia os clientes.
if (bucket && bucket === process.env.R2_BUCKET) {
  throw new Error("R2_BACKUP_BUCKET não pode ser o mesmo bucket das fotos: ele é público.");
}

const folder = path.join(root, "backups");
mkdirSync(folder, { recursive: true });
const name = `${database}-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`;
const file = path.join(folder, name);

// A senha vai por variável de ambiente, não pela linha de comando (visível a outros processos).
const result = spawnSync(process.env.PG_DUMP || "pg_dump", ["--format=custom", "--no-owner", "--file", file], {
  stdio: "inherit",
  env: {
    ...process.env,
    PGHOST: target.hostname,
    PGPORT: target.port || "5432",
    PGUSER: decodeURIComponent(target.username),
    PGPASSWORD: decodeURIComponent(target.password),
    PGDATABASE: database,
    ...(target.searchParams.get("sslmode") ? { PGSSLMODE: target.searchParams.get("sslmode")! } : {}),
  },
});
if (result.error) throw new Error(`Não foi possível rodar o pg_dump: ${result.error.message}`);
if (result.status !== 0) throw new Error(`pg_dump terminou com o código ${result.status}`);
console.log(`Cópia gravada: ${file} (${statSync(file).size} bytes)`);

if (bucket) {
  const storage = createR2Storage({ ...r2ConfigFromEnv({ ...process.env, R2_BUCKET: bucket }) });
  await storage.put(`backups/${name}`, new Uint8Array(readFileSync(file)), "application/octet-stream");
  console.log(`Enviada para o bucket ${bucket}.`);
} else {
  console.log("R2_BACKUP_BUCKET não definido: a cópia ficou só neste servidor.");
}
