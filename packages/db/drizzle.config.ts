import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  casing: "snake_case",
  schema: "./schema/index.ts",
  out: "./drizzle",
  // Só `migrate` precisa do banco; `generate` funciona sem a variável.
  ...(process.env.DATABASE_URL ? { dbCredentials: { url: process.env.DATABASE_URL } } : {}),
});
