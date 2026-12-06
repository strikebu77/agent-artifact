#!/usr/bin/env bash
set -euo pipefail

target=$1
media=$(cd "$2" && pwd)
version=$(bun -e 'console.log((await import("./package.json")).default.version)')
name="agent-artifact-$version-$target"
folder="dist/$name"
mkdir -p "$folder/bin" "$folder/notices"
bun build --compile --target="bun-$target" --minify src/cli.ts --outfile "$folder/bin/artifact"
cp "$media/bin/ffmpeg" "$media/bin/ffprobe" "$folder/bin/"
cp "$media/notices/"* "$folder/notices/"
cp LICENSE README.md "$folder/"
bun scripts/notices.ts "$folder/notices"
if [[ "$target" = darwin-* ]]; then
  for executable in "$folder/bin/"*; do codesign --force --sign - "$executable"; done
fi
tar -C dist -czf "dist/$name.tar.gz" "$name"
