FROM node:26-slim AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/privacy-transport/package.json packages/privacy-transport/
COPY packages/intents-core/package.json packages/intents-core/
COPY apps/api/package.json apps/api/

RUN npm install --workspace @underbook/privacy-transport --workspace @underbook/intents-core --workspace @underbook/api

COPY packages/privacy-transport packages/privacy-transport
COPY packages/intents-core packages/intents-core
COPY apps/api apps/api

RUN npm --workspace @underbook/privacy-transport run build \
 && npm --workspace @underbook/intents-core run build \
 && npm --workspace @underbook/api run build

FROM node:26-slim AS runner

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/privacy-transport/package.json packages/privacy-transport/
COPY packages/intents-core/package.json packages/intents-core/
COPY apps/api/package.json apps/api/

RUN npm install --omit=dev --workspace @underbook/privacy-transport --workspace @underbook/intents-core --workspace @underbook/api

COPY --from=builder /app/packages/privacy-transport/dist packages/privacy-transport/dist
COPY --from=builder /app/packages/intents-core/dist packages/intents-core/dist
COPY --from=builder /app/apps/api/dist apps/api/dist

ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787

CMD ["node", "apps/api/dist/index.js"]
