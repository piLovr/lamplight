FROM node:26-alpine AS base
RUN npm install --global pnpm@12.24.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/schema/package.json packages/schema/

FROM alpine:3 AS icons
RUN apk add --no-cache git
COPY scripts/fetch-icons.sh .
RUN sh fetch-icons.sh /icons

FROM base AS web
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps/web apps/web
RUN pnpm build

FROM base AS deps
RUN pnpm install --frozen-lockfile --prod --filter @lamplight/server...

FROM node:26-alpine
WORKDIR /app
COPY --from=deps /app ./
COPY packages/schema/src packages/schema/src
COPY apps/server/src apps/server/src
COPY --from=web /app/apps/web/dist apps/web/dist
COPY services services
COPY --from=icons /icons icons/brands
RUN mkdir /data /link && chown node:node /data /link
ENV NODE_ENV=production LAMPLIGHT_DATA=/data
USER node
EXPOSE 8420
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1:8420/api/session || exit 1
CMD ["node", "apps/server/src/main.ts"]
