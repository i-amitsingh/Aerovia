FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

FROM dependencies AS api-build
COPY apps/api apps/api
RUN pnpm db:generate && pnpm --filter @aerovia/api build

FROM api-build AS migrate
COPY deploy/grants.sql /app/grants.sql
USER node
CMD ["sh","-ec","pnpm db:migrate && pnpm db:seed && pnpm --filter @aerovia/api exec prisma db execute --file /app/grants.sql"]

FROM base AS api
ENV NODE_ENV=production PORT=4000
COPY --from=api-build /app/node_modules ./node_modules
COPY --from=api-build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=api-build /app/apps/api/dist ./apps/api/dist
WORKDIR /app/apps/api
USER node
EXPOSE 4000
CMD ["node","dist/main.js"]

FROM dependencies AS web-build
COPY apps/web apps/web
ENV CONTAINER_BUILD=1
RUN pnpm --filter @aerovia/web build

FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node","apps/web/server.js"]
