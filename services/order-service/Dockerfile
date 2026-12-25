# Build context: the monorepo root.  docker build -f services/order-service/Dockerfile .
ARG SERVICE=order-service

FROM node:20-alpine AS build
ARG SERVICE
RUN npm install -g pnpm@12.6.0
WORKDIR /repo
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json .npmrc ./
COPY packages ./packages
COPY services/${SERVICE} ./services/${SERVICE}
RUN pnpm install --frozen-lockfile --filter "@yc/${SERVICE}..."
RUN pnpm --filter "@yc/${SERVICE}^..." run build \
 && cd services/${SERVICE} && (npx prisma generate || true) && pnpm run build
RUN pnpm --filter "@yc/${SERVICE}" deploy --prod --legacy /out \
 && cp -r services/${SERVICE}/dist /out/dist \
 && (cp -r services/${SERVICE}/generated /out/generated || true) \
 && (cp -r services/${SERVICE}/prisma /out/prisma || true)

FROM node:20-alpine AS runtime
ARG SERVICE
RUN apk add --no-cache openssl tini chromium nss freetype harfbuzz ttf-freefont
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build --chown=app:app /out ./
ENV NODE_ENV=production
USER app
EXPOSE 3050
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3050}/health/live || exit 1
# Local/Compose: apply migrations, then start. In Kubernetes a Job runs `prisma migrate deploy` (design 10.2).
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "if [ -f prisma/schema.prisma ] && [ \"${RUN_MIGRATIONS:-true}\" = \"true\" ]; then npx prisma migrate deploy; fi && node dist/main.js"]
