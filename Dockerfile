# syntax=docker/dockerfile:1

# 1. L'interface (React)
FROM node:24-trixie-slim AS interface
WORKDIR /site
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY public ./public
COPY resources ./resources
RUN npm run build

# 2. Le serveur (Laravel Rust)
FROM rust:1.100-slim-trixie AS serveur
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake pkg-config perl && rm -rf /var/lib/apt/lists/*
WORKDIR /site
COPY Cargo.toml Cargo.lock build.rs ./
COPY database ./database
COPY src ./src
# Les dépendances déjà compilées sont gardées d'une construction à l'autre.
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/site/target \
    cargo build --release --locked && cp target/release/arbre-familial /arbre-familial

# 3. L'image finale : un programme, ses pages, et de quoi sauvegarder la base
FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl postgresql-client \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /site --shell /usr/sbin/nologin arbre
WORKDIR /site
COPY --from=serveur /arbre-familial /usr/local/bin/arbre
COPY --from=interface --chown=arbre /site/public ./public
COPY --chown=arbre resources/views ./resources/views
COPY --chmod=755 docker/demarrer.sh docker/sauvegarder.sh /usr/local/bin/
RUN mkdir -p storage/app/private storage/logs storage/framework /sauvegardes && chown -R arbre /site storage /sauvegardes && chmod 755 /site
ENV APP_BASE_PATH=/site
USER arbre
EXPOSE 8000
CMD ["demarrer.sh"]
