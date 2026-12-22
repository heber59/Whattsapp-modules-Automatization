# syntax=docker/dockerfile:1
FROM node:22.22.2-bookworm-slim AS deps
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && mkdir -p /workspace && chown node:node /workspace
WORKDIR /workspace
USER node
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY --chown=node:node apps/api/package.json apps/api/package.json
COPY --chown=node:node apps/web/package.json apps/web/package.json
COPY --chown=node:node packages/contracts/package.json packages/contracts/package.json
RUN corepack pnpm install --frozen-lockfile
COPY --chown=node:node . .
RUN pnpm --filter @wa/api build

FROM deps AS dev
ENV NODE_ENV=development
WORKDIR /workspace/apps/api
RUN mkdir -p docker && cp /workspace/docker/migrate.cjs /workspace/docker/authoring-rls.sql docker/
CMD ["node","dist/main.js"]

FROM deps AS api-build
RUN pnpm --filter @wa/api deploy --legacy --prod /workspace/release-api

FROM node:22.22.2-bookworm-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-build --chown=node:node /workspace/release-api/ ./
COPY --chown=node:node docker/migrate.cjs docker/authoring-rls.sql ./docker/
USER node
CMD ["node","dist/main.js"]

FROM deps AS web-build
RUN pnpm --filter @wa/web build && mkdir -p apps/web/public
FROM node:22.22.2-bookworm-slim AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=web-build --chown=node:node /workspace/apps/web/.next/standalone/ ./
COPY --from=web-build --chown=node:node /workspace/apps/web/.next/static/ ./apps/web/.next/static/
COPY --from=web-build --chown=node:node /workspace/apps/web/public/ ./apps/web/public/
USER node
CMD ["node","apps/web/server.js"]

FROM postgres:17-alpine AS database
COPY --chmod=755 docker/init-db.sh /docker-entrypoint-initdb.d/01-ottervia-roles.sh