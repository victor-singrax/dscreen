FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=127.0.0.1 PORT=3001
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY src/shareQuality.ts src/shareQuality.test.ts ./src/
USER node
CMD ["./node_modules/.bin/tsx", "server/index.ts"]
