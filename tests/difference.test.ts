import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readdir, rename, rm } from 'node:fs/promises';
import { mediaCommand, type PreparedAsset } from '../src/media.ts';
import { formatDifference, pixelDifference } from '../src/render/html/compare/difference.ts';
import { directory } from './helpers.ts';

test('difference labels preserve near matches and use the report locale', () => {
  expect(formatDifference(0, 'en')).toBe('0%');
  expect(formatDifference(0.000001, 'en')).toBe('<0.01%');
  expect(formatDifference(0.999999, 'en')).toBe('>99.99%');
  expect(formatDifference(1, 'en')).toBe('100%');
  expect(formatDifference(0.158186, 'ru')).toBe('15,82\u00a0%');
});

test('difference counts composited pixels once and caches the result for both orders', async () => {
  const folder = await directory();
  try {
    async function frame(name: string, pixels: number[][]): Promise<PreparedAsset> {
      const path = join(folder, name + '.webp');
      await mediaCommand(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-s',
          '2x2',
          '-i',
          'pipe:0',
          '-frames:v',
          '1',
          path + '.png',
        ],
        Uint8Array.from(pixels.flat()),
      );
      await Bun.file(path + '.png')
        .image()
        .webp({ lossless: true })
        .write(path);
      return { path, extension: 'webp', mime: 'image/webp', width: 2, height: 2 };
    }
    const white = [255, 255, 255, 255];
    const black = [0, 0, 0, 255];
    const clear = [0, 0, 0, 0];
    const before = await frame('a', [white, black, clear, white]);
    const after = await frame('b', [clear, white, white, [0, 0, 0, 1]]);
    expect(await pixelDifference(before, before)).toBe(0);
    expect(await pixelDifference(before, { ...after, width: 4 })).toBeUndefined();
    expect(await pixelDifference(before, { ...after, height: 4 })).toBeUndefined();
    expect(await pixelDifference(before, after)).toBe(0.5);
    const files = (await readdir(folder)).filter((file) => file.endsWith('.txt'));
    expect(files).toHaveLength(1);
    const cache = join(folder, files[0]!);
    await Bun.write(cache, '5');
    expect(await pixelDifference(before, after)).toBe(0.5);
    expect(await Bun.file(cache).text()).toBe('2');
    await rename(before.path, join(folder, 'moved.webp'));
    expect(await pixelDifference(after, before)).toBe(0.5);
    expect(await pixelDifference(after, { ...before, path: join(folder, 'invalid.webp') })).toBeUndefined();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
