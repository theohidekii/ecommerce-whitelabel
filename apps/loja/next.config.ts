import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const root = path.join(process.cwd(), "../..");

// O .env fica na raiz do repositório. Variáveis já definidas no ambiente têm prioridade.
const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config: NextConfig = {
  transpilePackages: ["@skale/core", "@skale/db"],
  turbopack: { root },
  outputFileTracingRoot: root,
};

export default config;
