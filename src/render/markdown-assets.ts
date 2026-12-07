import { copyFile, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { cachePath, mediaCommand } from '../media.ts';
import type { PreparedAsset } from '../media.ts';
import { atomicFile } from '../store.ts';
import { annotationShapes, rasterOverlay } from './annotation.ts';
import type { Annotation } from './annotation.ts';
import { chartSvg } from './chart-svg.ts';

export type MarkdownAssets = ReturnType<typeof markdownAssets>;

async function annotatedImage(root: string, asset: PreparedAsset, annotations: Annotation[], path: string) {
  const { width, height } = asset;
  const digest = new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify([
        basename(asset.path),
        width,
        height,
        annotations.map(({ data }) => [data.geometry, data.style]),
      ]),
    )
    .digest('hex');
  const cached = join(cachePath(root), `v1-annotated-${digest}.webp`);
  try {
    await copyFile(cached, path);
    return;
  } catch (error) {
    if (!['ENOENT', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
  const overlay = rasterOverlay(annotationShapes(annotations, width, height), width, height);
  const png = `${path}.png`;
  try {
    await mediaCommand(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        asset.path,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${width}x${height}`,
        '-i',
        'pipe:0',
        '-filter_complex',
        '[0:v][1:v]overlay=format=rgb',
        '-frames:v',
        '1',
        png,
      ],
      overlay,
    );
    await Bun.file(png).image().webp({ lossless: true }).write(path);
  } finally {
    await rm(png, { force: true });
  }
  // The staged image can still be exported if the persistent cache is unwritable.
  await atomicFile(cached, (temporary) => copyFile(path, temporary)).catch(() => {});
}

export function markdownAssets(root: string, directory: string) {
  const files = new Set<string>();

  async function media(asset: PreparedAsset, annotations: Annotation[] = []) {
    const digest = new Bun.CryptoHasher('sha256')
      .update(JSON.stringify([basename(asset.path), annotations]))
      .digest('hex');
    const relative = `assets/${digest}.${asset.extension}`;
    if (files.has(relative)) return relative;

    const path = join(directory, relative);
    if (annotations.length) await annotatedImage(root, asset, annotations, path);
    else await copyFile(asset.path, path);
    files.add(relative);
    return relative;
  }

  async function chart(data: Parameters<typeof chartSvg>[0]) {
    const svg = chartSvg(data);
    const digest = new Bun.CryptoHasher('sha256').update(svg).digest('hex');
    const relative = `assets/${digest}.svg`;
    if (!files.has(relative)) {
      await Bun.write(join(directory, relative), svg);
      files.add(relative);
    }
    return relative;
  }

  return { files, media, chart };
}
