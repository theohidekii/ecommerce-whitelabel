/**
 * Usuários do painel pelo terminal.
 *   pnpm admin criar email@exemplo.com "Nome" [--plataforma]
 *   pnpm admin senha email@exemplo.com
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AuthError, createUser, resetPassword } from "@skale/db/auth";
import { createDb } from "@skale/db/client";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const platform = args.includes("--plataforma");
const [command, email, name] = args.filter((arg) => !arg.startsWith("--"));

if (!process.env.DATABASE_URL) throw new Error("Defina DATABASE_URL (veja .env.example)");
const db = createDb(process.env.DATABASE_URL);
const password = randomBytes(12).toString("base64url");

try {
  if (command === "criar" && email && name) {
    await createUser(db, {
      email,
      name,
      password,
      role: platform ? "platform_admin" : "store_admin",
      mustChangePassword: true,
    });
  } else if (command === "senha" && email) {
    await resetPassword(db, email, password);
  } else {
    throw new AuthError('Uso:\n  pnpm admin criar email "Nome" [--plataforma]\n  pnpm admin senha email');
  }
  console.log(`Senha provisória (mostrada só agora): ${password}\nEntre em /entrar e escolha uma nova.`);
} catch (error) {
  if (!(error instanceof AuthError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
