FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/build.js ./scripts/build.js
COPY public/ ./public/
COPY server/engine.js ./server/engine.js
COPY shared/ ./shared/
COPY src/ ./src/
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=47839 DATA_DIR=/var/lib/sonora
RUN mkdir -p /var/lib/sonora/team /var/lib/sonora/backups \
    && chown -R node:node /var/lib/sonora \
    && chmod 0700 /var/lib/sonora /var/lib/sonora/team /var/lib/sonora/backups
COPY --from=build /app/node_modules ./node_modules/
COPY --from=build /app/dist ./dist/
COPY package.json package-lock.json ./
COPY server/ ./server/
COPY shared/ ./shared/
COPY scripts/backup.js ./scripts/backup.js
COPY scripts/recover.js ./scripts/recover.js
USER node
EXPOSE 47839
# The server verifies the external Host even on a container-local HTTP probe.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "-e", "require('node:http').get({hostname:'127.0.0.1',port:process.env.PORT,path:'/api/health',headers:{Host:new URL(process.env.PUBLIC_ORIGIN).host}},r=>{r.resume();process.exitCode=r.statusCode===200?0:1}).on('error',()=>process.exit(1))"]
CMD ["node", "server/main.js"]
