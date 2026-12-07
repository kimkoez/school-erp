# syntax=docker/dockerfile:1
# Multi-stage build. "tools" = full toolchain (migrations, admin CLI, seed). "runner" = small production server.
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm exec prisma generate

FROM deps AS tools
COPY . .
RUN pnpm exec prisma generate
ENV NODE_ENV=production

FROM tools AS builder
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
# Tesseract OCR (Apache-2.0, offline) for payment slips — no paid AI/OCR service (spec §15).
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-eng \
 && addgroup -S app && adduser -S app -G app \
 && mkdir -p /data/uploads && chown app:app /data/uploads
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
COPY --from=builder --chown=app:app /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
