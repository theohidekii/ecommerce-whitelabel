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
  poweredByHeader: false,
  experimental: {
    authInterrupts: true,
    // Envio de fotos pelo painel (limite de 10 MB por imagem).
    serverActions: { bodySizeLimit: "11mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};

export default config;
