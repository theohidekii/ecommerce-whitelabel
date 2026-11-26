# syntax=docker/dockerfile:1
# Uma imagem serve para todos os clientes: tudo o que muda vem do banco e das
# variáveis de ambiente, na hora de rodar.

ARG NODE_VERSION=22
# Cliente do Postgres para a cópia do banco: igual ou mais novo que o servidor.
ARG PG_MAJOR=17

FROM node:${NODE_VERSION}-alpine AS base
ENV PNPM_HOME=/pnpm COREPACK_HOME=/pnpm/corepack NEXT_TELEMETRY_DISABLED=1
ENV PATH=/pnpm:$PATH
WORKDIR /app
RUN corepack enable

# ---- dependências (só mudam quando os package.json mudam)
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/loja/package.json apps/loja/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/integracoes/package.json packages/integracoes/
RUN pnpm install --frozen-lockfile

# ---- build (não precisa de banco nem de segredos)
FROM deps AS build
COPY . .
RUN pnpm build && rm -rf apps/loja/.next/cache

# ---- só o necessário para rodar
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/loja/package.json apps/loja/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/integracoes/package.json packages/integracoes/
RUN pnpm install --frozen-lockfile --prod

FROM base AS runtime
ARG PG_MAJOR
RUN apk add --no-cache "postgresql${PG_MAJOR}-client"
ENV NODE_ENV=production PORT=3000

COPY --from=prod-deps /app ./
# Só o pnpm baixado pelo corepack (os pacotes já estão em node_modules).
COPY --from=prod-deps --chown=node:node /pnpm/corepack /pnpm/corepack
# Código usado pelo servidor e pelos comandos (admin, stock, store:configure, backup).
COPY packages ./packages
COPY apps/loja/next.config.ts apps/loja/tsconfig.json apps/loja/
COPY apps/loja/scripts apps/loja/scripts
COPY apps/loja/src apps/loja/src
COPY tsconfig.json ./
COPY database ./database
COPY docs/loja.exemplo.json docs/
COPY --from=build /app/apps/loja/.next apps/loja/.next

# O servidor não roda como root; só estas pastas aceitam escrita.
RUN mkdir -p backups apps/loja/.next/cache && chown -R node:node backups apps/loja/.next
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1

# Node direto, sem o pnpm no meio, para receber o sinal de parada.
WORKDIR /app/apps/loja
CMD ["node", "node_modules/next/dist/bin/next", "start"]
