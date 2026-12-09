# Build do frontend
FROM node:22-alpine AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Servidor
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 FLUXO_DB=/data/fluxo.db FLUXO_WEB_DIR=/app/web/dist
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev
COPY server/src ./server/src
COPY --from=web /app/web/dist ./web/dist
VOLUME /data
EXPOSE 3000
CMD ["node", "server/src/index.js"]
