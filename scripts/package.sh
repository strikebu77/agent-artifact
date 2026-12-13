#!/usr/bin/env bash
set -euo pipefail

target=$1
media=$(cd "$2" && pwd)
version=$(bun -e 'console.log((await import("./package.json")).default.version)')
name="agent-artifact-$version-$target"
folder="dist/$name"
mkdir -p "$folder/bin" "$folder/notices"
compile=(--target="bun-$target")
if [[ -n ${3:-} ]]; then
  compile+=(--compile-executable-path="$3")
fi
bun build --compile "${compile[@]}" --minify src/cli.ts --outfile "$folder/bin/artifact"
cp "$media/bin/ffmpeg" "$media/bin/ffprobe" "$folder/bin/"
cp "$media/notices/"* "$folder/notices/"
cp LICENSE README.md "$folder/"
bun scripts/notices.ts "$folder/notices"
cp src/render/html/fonts/OFL.txt "$folder/notices/Geist-1.9.2-OFL.txt"
archive=(-C dist -czf "dist/$name.tar.gz")
if [[ "$target" = darwin-* ]]; then
  for executable in "$folder/bin/"*; do codesign --force --sign - "$executable"; done
  # Keep AppleDouble sidecars and local extended attributes out of the release.
  archive+=(--no-mac-metadata --no-xattrs)
fi
tar "${archive[@]}" "$name"
