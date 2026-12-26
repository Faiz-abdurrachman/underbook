FROM node:26-slim

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/privacy-transport/package.json packages/privacy-transport/
COPY packages/intents-core/package.json packages/intents-core/
COPY apps/api/package.json apps/api/

RUN npm install --omit=dev --workspace @underbook/privacy-transport --workspace @underbook/intents-core --workspace @underbook/api

COPY packages/privacy-transport/dist packages/privacy-transport/dist
COPY packages/intents-core/dist packages/intents-core/dist
COPY apps/api/dist apps/api/dist

ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787

CMD ["node", "apps/api/dist/index.js"]
