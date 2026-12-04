# Multi-stage Dockerfile for Beta Schedule (Express + React + SQLite)
FROM node:22-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app

# su-exec allows entrypoint to fix host bind-mount ownership and drop root cleanly
RUN apk add --no-cache su-exec

ENV NODE_ENV=production
ENV PORT=3010
ENV LISTEN_HOST=0.0.0.0
ENV DATA_DIR=/app/data

RUN mkdir -p /app/data && chown -R node:node /app/data

COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package*.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node server ./server
COPY --chown=node:node shared ./shared
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3010

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3010}/api/health" || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server/index.mjs"]
