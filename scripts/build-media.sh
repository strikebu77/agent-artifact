#!/usr/bin/env bash
set -euo pipefail

script=$(cd "$(dirname "$0")" && pwd)/$(basename "$0")
prefix=$(mkdir -p "$1" && cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
mkdir -p "$prefix/notices" "$prefix/sources"

ffmpeg=9.1
vpx=1.17.0
opus=1.6.1
webp=1.6.0
jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || nproc)
if ((jobs > 4)); then jobs=4; fi

fetch() {
  curl --fail --silent --show-error --location --retry 3 --proto '=https' "$1" -o "$prefix/sources/$2"
}
fetch "https://ffmpeg.org/releases/ffmpeg-$ffmpeg.tar.xz" ffmpeg.tar.xz
fetch "https://codeload.github.com/webmproject/libvpx/tar.gz/refs/tags/v$vpx" libvpx.tar.gz
fetch "https://downloads.xiph.org/releases/opus/opus-$opus.tar.gz" opus.tar.gz
fetch "https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-$webp.tar.gz" libwebp.tar.gz

unpack() {
  mkdir "$1"
  tar -xf "$prefix/sources/$2" -C "$1" --strip-components=1
}
unpack ffmpeg ffmpeg.tar.xz
unpack libvpx libvpx.tar.gz
unpack opus opus.tar.gz
unpack libwebp libwebp.tar.gz

export PKG_CONFIG_PATH="$prefix/lib/pkgconfig:$prefix/lib64/pkgconfig"
if [[ $(uname -s) = Darwin ]]; then
  export MACOSX_DEPLOYMENT_TARGET=13.0
fi
(
  cd libvpx
  ./configure --prefix="$prefix" --disable-shared --enable-static --disable-examples --disable-unit-tests --disable-docs
  make -j"$jobs" && make install
)
(
  cd opus
  ./configure --prefix="$prefix" --disable-shared --enable-static --disable-doc
  make -j"$jobs" && make install
)
(
  cd libwebp
  ./configure --prefix="$prefix" --disable-shared --enable-static --disable-sdl --disable-gl --disable-png --disable-jpeg --disable-tiff --disable-gif
  make -j"$jobs" && make install
)
flags=(--disable-autodetect --disable-shared --enable-static --disable-doc --disable-debug
  --disable-ffplay --disable-gpl --disable-nonfree --enable-zlib --enable-libvpx --enable-libopus
  --enable-libwebp --pkg-config-flags=--static)
if [[ $(uname -s) = Linux ]]; then flags+=(--extra-ldflags=-static); fi
(
  cd ffmpeg
  ./configure --prefix="$prefix" "${flags[@]}"
  make -j"$jobs" ffmpeg ffprobe
  mkdir -p "$prefix/bin"
  cp ffmpeg ffprobe "$prefix/bin/"
)
cp ffmpeg/COPYING.LGPLv2.1 "$prefix/notices/FFmpeg.txt"
cp libvpx/LICENSE "$prefix/notices/libvpx.txt"
cp libvpx/PATENTS "$prefix/notices/libvpx-PATENTS.txt"
cp opus/COPYING "$prefix/notices/Opus.txt"
cp libwebp/COPYING "$prefix/notices/libwebp.txt"
cp libwebp/PATENTS "$prefix/notices/libwebp-PATENTS.txt"
"$prefix/bin/ffmpeg" -buildconf > "$prefix/notices/FFmpeg-buildconf.txt" 2>&1
cp "$script" "$prefix/sources/build-media.sh"
