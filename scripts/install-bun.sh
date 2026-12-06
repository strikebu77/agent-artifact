#!/usr/bin/env bash
set -euo pipefail

destination=$1
platform=${2:-$(uname -s)-$(uname -m)}
case "$platform" in
  Darwin-arm64|darwin-arm64) target=darwin-aarch64 ;;
  Darwin-x86_64|darwin-x64) target=darwin-x64 ;;
  Linux-aarch64|linux-arm64) target=linux-aarch64 ;;
  Linux-x86_64|linux-x64) target=linux-x64 ;;
  linux-arm64-musl) target=linux-aarch64-musl ;;
  linux-x64-musl) target=linux-x64-musl ;;
  *)
    printf 'Unsupported Bun target: %s\n' "$platform" >&2
    exit 1
    ;;
esac

version=$(cat "$(dirname "$0")/../.bun-version")
temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT
curl -fsSL --http1.1 --retry 3 --retry-all-errors \
  "https://registry.npmjs.org/@oven/bun-$target/-/bun-$target-$version.tgz" -o "$temporary/bun.tgz"
tar -xzf "$temporary/bun.tgz" -C "$temporary" package/bin/bun
mkdir -p "$destination"
install -m 755 "$temporary/package/bin/bun" "$destination/bun"
