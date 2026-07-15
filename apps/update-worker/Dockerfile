FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/update-worker/package.json ./apps/update-worker/
RUN npm install --ignore-scripts \
  && npm rebuild esbuild --foreground-scripts

COPY packages/shared ./packages/shared
COPY apps/update-worker ./apps/update-worker
COPY VERSION ./VERSION
COPY updates ./updates

RUN npm run build:shared

WORKDIR /app/apps/update-worker
EXPOSE 4001

CMD ["npx", "tsx", "src/index.ts"]
