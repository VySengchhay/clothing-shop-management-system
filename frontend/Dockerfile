# syntax=docker/dockerfile:1.7
#
# Targets
#   dev      — hot reload, source mounted by docker compose
#   runtime  — production: node .output/server/index.mjs (Nuxt server, SSR)

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NUXT_TELEMETRY_DISABLED=1
RUN npm install -g npm@11 --no-audit --no-fund

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts

FROM deps AS dev
ENV NODE_ENV=development
EXPOSE 3000
CMD ["sh", "docker/dev-entrypoint.sh"]

FROM deps AS build
COPY . .
RUN npx nuxt prepare && npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.source="https://github.com/VySengchhay/clothing-shop-management-system" \
      org.opencontainers.image.title="clothing-shop-web" \
      org.opencontainers.image.revision="${GIT_SHA}"
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    GIT_SHA=${GIT_SHA}
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
# .output is self-contained: no node_modules needed
COPY --from=build --chown=node:node /app/.output ./.output
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", ".output/server/index.mjs"]
