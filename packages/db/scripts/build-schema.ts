/**
 * Consolida as migrations do Drizzle e o schema do pg-boss em `schema.sql`,
 * (só a estrutura) e em `database/setup.sql` (estrutura + configuração inicial,
 * a query única de um cliente novo). Não edite os arquivos gerados.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getConstructionPlans } from "pg-boss";

type Journal = { entries: { tag: string; when: number }[] };

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8").replaceAll("\r\n", "\n");

export const schemaPath = resolve(root, "schema.sql");

export const setupPath = resolve(root, "../../database/setup.sql");

/** O schema e a configuração inicial, na mesma transação. */
export function buildSetupSql(): string {
  const header = [
    "-- GERADO por packages/db/scripts/build-schema.ts. Não editar este arquivo no repositório.",
    "-- CONFIGURA O BANCO DE UMA LOJA NOVA DE UMA VEZ: estrutura e configuração inicial.",
    "-- Rode uma única vez, em um banco VAZIO (psql ou o editor SQL do seu provedor).",
    "-- Para outro cliente, edite a seção \"configuração inicial\", no fim, na sua cópia.",
  ].join("\n");
  // Sem o cabeçalho próprio e sem o COMMIT final, para a configuração entrar na mesma transação.
  const schema = buildSchemaSql();
  const body = schema.slice(schema.indexOf("BEGIN;"), schema.lastIndexOf("COMMIT;"));
  const settings = read("initial-settings.sql").trim();
  return `${header}\n\n${body}-- ===== configuração inicial =====\n${settings}\n\nCOMMIT;\n`;
}

export function buildSchemaSql(): string {
  const { entries } = JSON.parse(read("drizzle/meta/_journal.json")) as Journal;

  const migrations = entries.map(({ tag }) => {
    const body = read(`drizzle/${tag}.sql`).replaceAll("--> statement-breakpoint", "").trim();
    return `-- ===== migration ${tag} =====\n${body}`;
  });

  // Registra as migrations como aplicadas, para que `drizzle-kit migrate`
  // num banco criado por este arquivo rode apenas as migrations futuras.
  const applied = entries
    .map(({ tag, when }) => {
      // O Drizzle calcula o hash sobre o conteúdo do arquivo.
      const hash = createHash("sha256").update(read(`drizzle/${tag}.sql`)).digest("hex");
      return `  ('${hash}', ${when})`;
    })
    .join(",\n");

  // O pg-boss traz a própria transação; usamos uma só para o arquivo inteiro.
  const queue = getConstructionPlans()
    .replace(/^\s*BEGIN;\s*$/m, "")
    .replace(/^\s*COMMIT;\s*$(?![\s\S]*^\s*COMMIT;\s*$)/m, "")
    .trim();

  return [
    "-- GERADO por scripts/build-schema.ts. Não editar.",
    "-- Uso, em um banco VAZIO:  psql \"$DATABASE_URL\" -v ON_ERROR_STOP=1 -f schema.sql",
    "BEGIN;",
    ...migrations,
    `-- ===== controle de migrations =====
CREATE SCHEMA drizzle;
CREATE TABLE drizzle.__drizzle_migrations (
  id serial PRIMARY KEY,
  hash text NOT NULL,
  created_at bigint
);
INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES
${applied};`,
    `-- ===== fila de jobs (pg-boss) =====\n${queue}`,
    "COMMIT;",
    "",
  ].join("\n\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(schemaPath, buildSchemaSql());
  writeFileSync(setupPath, buildSetupSql());
  console.log(`Gerados ${schemaPath} e ${setupPath}`);
}
