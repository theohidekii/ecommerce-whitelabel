## Codebase Overview

E-commerce white-label: um deploy e um banco por cliente, com tudo o que é do cliente em `store_settings` e variáveis de ambiente. Nada específico de cliente entra no código.

**Stack**: Next.js + TypeScript, Drizzle + PostgreSQL 17, pg-boss, Zod, Vitest, pnpm workspaces.
**Structure**: `apps/loja` (vitrine e painel), `packages/core` (regras puras), `packages/db` (banco), `packages/integracoes` (serviços externos).

For detailed architecture, see [docs/CODEBASE_MAP.md](docs/CODEBASE_MAP.md).
