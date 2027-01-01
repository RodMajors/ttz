FROM node:26.13.1-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

FROM base AS web
ENV NEXT_TELEMETRY_DISABLED=1
COPY --chown=node:node apps/web/.next/standalone/ ./
COPY --chown=node:node apps/web/.next/static/ ./apps/web/.next/static/
COPY --chown=node:node apps/web/public/ ./apps/web/public/
USER node
CMD ["node", "apps/web/server.js"]

FROM base AS dependencies
RUN npm install --global pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/time/package.json packages/time/
COPY packages/warcraft-logs/package.json packages/warcraft-logs/
RUN pnpm --filter @ttz/api... --filter @ttz/worker... install --frozen-lockfile --ignore-scripts --prod=false

FROM base AS backend
COPY --from=dependencies /app/ ./
COPY packages/database/prisma/ ./packages/database/prisma/
RUN cd packages/database && DATABASE_URL=mysql://build:build@127.0.0.1:3306/build node node_modules/prisma/build/index.js generate
ENV PRISMA_QUERY_ENGINE_LIBRARY=/app/packages/database/generated/client/libquery_engine-debian-openssl-3.0.x.so.node
COPY apps/api/dist/server.cjs ./apps/api/dist/server.cjs
COPY apps/worker/dist/worker.cjs ./apps/worker/dist/worker.cjs
USER node
CMD ["node", "apps/api/dist/server.cjs"]
