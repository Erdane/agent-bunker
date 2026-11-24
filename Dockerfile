# BUNKER server image: builds the web app, then runs the Node server (no file watcher;
# agents push through POST /api/agent-event with BUNKER_TOKEN).
#
#   docker build -t agent-bunker .
#   docker run -d -p 127.0.0.1:3030:3030 -e BUNKER_TOKEN=<random 32+ chars> agent-bunker

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3030 WATCH_DIR=off
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
COPY --from=build /app/src/server ./src/server
COPY --from=build /app/src/shared ./src/shared
# optional token ledger (DATA_DIR=/data + a volume); owned by node so a named volume inherits it
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3030
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3030/api/health || exit 1
CMD ["node", "src/server/index.ts"]
