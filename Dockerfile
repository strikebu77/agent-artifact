# syntax=docker/dockerfile:1
FROM debian:trixie-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 bun \
    && useradd --uid 1000 --gid bun --create-home bun \
    && install -d -o bun -g bun /app

WORKDIR /app
COPY .bun-version ./
COPY scripts/install-bun.sh scripts/
RUN bash scripts/install-bun.sh /usr/local/bin \
    && ln -s bun /usr/local/bin/bunx
USER bun

COPY --chown=bun:bun package.json bun.lock ./
RUN --mount=type=cache,target=/tmp/bun-cache,uid=1000,gid=1000 \
    BUN_INSTALL_CACHE_DIR=/tmp/bun-cache bun ci

COPY --chown=bun:bun . .

CMD ["bash"]
