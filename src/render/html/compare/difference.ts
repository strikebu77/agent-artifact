import { basename, dirname, join } from 'node:path';
import { ArtifactError } from '../../../errors.ts';
import { mediaOutput, type PreparedAsset } from '../../../media.ts';
import { atomicFile } from '../../../store.ts';

// Composite each channel onto white, matching the comparison background.
function onWhite(channel: number, alpha: number) {
  return 255 - Math.round(((255 - channel) * alpha) / 255);
}

function differences(row: Uint8Array) {
  const half = row.length / 2;
  let changed = 0;
  for (let i = 0; i < half; i += 4) {
    const j = i + half;
    const a = row[i + 3]!;
    const b = row[j + 3]!;
    for (let channel = 0; channel < 3; channel++) {
      const left = row[i + channel]!;
      const right = row[j + channel]!;
      if (a === 255 && b === 255 ? left !== right : onWhite(left, a) !== onWhite(right, b)) {
        changed++;
        break;
      }
    }
  }
  return changed;
}

async function compare(before: PreparedAsset, after: PreparedAsset) {
  // FFmpeg emits the first frames side by side. Keep one row in JS even when
  // a pipe chunk ends inside a pixel.
  const args = [
    '-nostdin',
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-i',
    before.path,
    '-protocol_whitelist',
    'file',
    '-i',
    after.path,
    '-filter_complex_threads',
    '1',
    '-filter_complex',
    '[0:v]format=rgba[a];[1:v]format=rgba[b];[a][b]hstack',
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgba',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ];
  return mediaOutput('ffmpeg', args, async (stream) => {
    const row = new Uint8Array(before.width * 8);
    let filled = 0;
    let rows = 0;
    let count = 0;
    for await (const chunk of stream) {
      let start = 0;
      while (start < chunk.length) {
        const size = Math.min(row.length - filled, chunk.length - start);
        row.set(chunk.subarray(start, start + size), filled);
        start += size;
        filled += size;
        if (filled === row.length) {
          count += differences(row);
          rows++;
          filled = 0;
        }
      }
    }
    return rows === before.height && filled === 0 ? count : undefined;
  });
}

export async function pixelDifference(before: PreparedAsset, after: PreparedAsset) {
  const { width, height } = before;
  if (width !== after.width || height !== after.height) return;
  if (before.path === after.path) return 0;
  const total = width * height;
  const files = [basename(before.path), basename(after.path)].sort();
  const key = new Bun.CryptoHasher('sha256').update(JSON.stringify([width, height, ...files])).digest('hex');
  const path = join(dirname(before.path), `v1-difference-${key}.txt`);
  const cached = await Bun.file(path)
    .text()
    .catch(() => '');
  if (/^\d+$/.test(cached) && Number(cached) <= total) return Number(cached) / total;

  // A missing decoder or unsupported animation must not disable the visual slider.
  const count = await compare(before, after).catch((error: unknown) => {
    if (error instanceof ArtifactError && ['MEDIA_ERROR', 'MEDIA_TOOL_MISSING'].includes(error.code)) return;
    if (['EACCES', 'ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '')) return;
    throw error;
  });
  if (count === undefined) return;
  await atomicFile(path, async (file) => {
    await Bun.write(file, String(count));
  }).catch(() => {});
  return count / total;
}

export function formatDifference(ratio: number, lang: string) {
  const percent = new Intl.NumberFormat([lang, 'en'], { style: 'percent', maximumFractionDigits: 2 });
  if (ratio > 0 && ratio < 0.0001) return '<' + percent.format(0.0001);
  if (ratio < 1 && ratio > 0.9999) return '>' + percent.format(0.9999);
  return percent.format(ratio);
}
