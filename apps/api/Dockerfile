# Keep backup/restore tooling on the same major version as the database image.
FROM postgres:16-bookworm AS postgres-client

# Orrbit API image. Built from the monorepo root as build context.
FROM node:22-bookworm-slim

# openssl is required by Prisma at runtime; the build toolchain is a fallback
# in case argon2/sharp have no prebuilt binary for the target platform.
# ffmpeg is used by the media-worker entrypoint (same image, different CMD).
RUN sed -i 's|URIs: http://deb.debian.org/debian$|URIs: http://ftp.fr.debian.org/debian|' /etc/apt/sources.list.d/debian.sources \
  && apt-get update \
  && apt-get install -y --no-install-recommends \
    openssl \
    python3 \
    make \
    g++ \
    ca-certificates \
    libpq5 \
    libreadline8 \
    rclone \
    ffmpeg \
    libvips42 \
  && rm -rf /var/lib/apt/lists/*

COPY --from=postgres-client /usr/lib/postgresql/16/bin/pg_dump /usr/local/bin/pg_dump
COPY --from=postgres-client /usr/lib/postgresql/16/bin/pg_restore /usr/local/bin/pg_restore
COPY --from=postgres-client /usr/lib/postgresql/16/bin/psql /usr/local/bin/psql

WORKDIR /app

# Install dependencies first (better layer caching). Only manifests are copied.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
# Skip lifecycle scripts during install to avoid flaky esbuild ETXTBSY under BuildKit,
# then rebuild native/scripted deps sequentially.
RUN npm install --ignore-scripts \
  && npm rebuild esbuild --foreground-scripts \
  && npm rebuild argon2 --foreground-scripts \
  && npm rebuild sharp --foreground-scripts

# Copy sources needed to run the API.
COPY VERSION ./VERSION
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

# Build the shared package and generate the Prisma client.
RUN npm run build:shared \
  && npm run prisma:generate --workspace @orrbit/api

WORKDIR /app/apps/api
EXPOSE 4000

# On start: apply migrations, seed idempotently, then run the server.
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx prisma/seed.ts && npx tsx src/server.ts"]
