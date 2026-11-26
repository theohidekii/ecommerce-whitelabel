import "server-only";
import { createDb, type Db } from "@skale/db/client";

// Guardado no globalThis para o recarregamento do dev não abrir um pool novo a cada alteração.
const globals = globalThis as { skaleDb?: Db };

export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Defina DATABASE_URL (veja .env.example)");
  return (globals.skaleDb ??= createDb(url));
}
