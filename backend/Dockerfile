# syntax=docker/dockerfile:1.7
#
# Targets
#   dev      — hot reload, source mounted by docker compose
#   migrate  — runs `prisma migrate deploy` (release step, once per deploy);
#              also `npx prisma db seed` once, to create the first admin
#   runtime  — small production image: node dist/main.js
#
# Build:  docker build -t clothing-shop-api --target runtime backend/

ARG NODE_VERSION=22

# ─── base ───────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false
# openssl: needed by the Prisma CLI (migrations); ca-certificates: TLS to Bakong / S3
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# Same npm major as the developers (npm 10 rewrites package-lock.json differently)
RUN npm install -g npm@11 --no-audit --no-fund

# ─── deps: all dependencies (dev included) ──────────────────
FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ─── dev ────────────────────────────────────────────────────
FROM deps AS dev
ENV NODE_ENV=development
EXPOSE 4000
# Installs new packages when package-lock.json changed, generates the Prisma client, starts Nest.
CMD ["sh", "docker/dev-entrypoint.sh"]

# ─── build ──────────────────────────────────────────────────
FROM deps AS build
COPY . .
RUN npx prisma generate && npm run build

# ─── migrate (release step) ─────────────────────────────────
FROM deps AS migrate
COPY prisma ./prisma
COPY prisma.config.ts ./
# The seed script uses the same database adapter as the app (UTC sessions).
COPY src/infra/prisma/pg-adapter.ts ./src/infra/prisma/pg-adapter.ts
CMD ["npx", "prisma", "migrate", "deploy"]

# ─── prod-deps: production dependencies only ────────────────
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts

# ─── runtime ────────────────────────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.source="https://github.com/VySengchhay/clothing-shop-management-system" \
      org.opencontainers.image.title="clothing-shop-api" \
      org.opencontainers.image.revision="${GIT_SHA}"
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    LOG_JSON=true \
    GIT_SHA=${GIT_SHA}
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# tini forwards SIGTERM so Nest can shut down gracefully
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
