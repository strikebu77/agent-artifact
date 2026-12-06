# syntax=docker/dockerfile:1
FROM oven/bun:1.4.5-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o bun -g bun /app

WORKDIR /app
USER bun

COPY --chown=bun:bun package.json bun.lock ./
RUN --mount=type=cache,target=/tmp/bun-cache,uid=1000,gid=1000 \
    BUN_INSTALL_CACHE_DIR=/tmp/bun-cache bun install --frozen-lockfile

COPY --chown=bun:bun . .

CMD ["bash"]
