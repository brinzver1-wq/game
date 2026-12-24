# BODY ID in one container: the app, and the two demo shops unless BODYID_DEMO=0. Settings come from the environment.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/viewer/package.json packages/viewer/
COPY apps/web/package.json apps/web/
COPY apps/stores/package.json apps/stores/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && rm -rf apps/web/.next/cache apps/web/.next/dev

FROM node:24-slim
ENV NODE_ENV=production BODYID_DATA_DIR=/data
WORKDIR /app
COPY --from=build --chown=node:node /app ./
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000 4001 4002
HEALTHCHECK --interval=30s --start-period=60s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "scripts/run.mjs", "start"]
