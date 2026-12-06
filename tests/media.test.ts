import { expect, spyOn, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaCommand, stageAsset } from '../src/media.ts';
import { directory } from './helpers.ts';

const unused = () => {
  throw new Error('Unexpected stdin read.');
};

test('HTTPS import follows a relative redirect and inspects the downloaded bytes', async () => {
  const root = await directory();
  const png = join(root, 'sample.png');
  await mediaCommand('ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=64x64',
    '-frames:v',
    '1',
    png,
  ]);
  const original = await Bun.file(png).bytes();
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/files/console' } }))
    .mockResolvedValueOnce(new Response(original));
  try {
    const { asset, staging } = await stageAsset(root, 'https://example.test/untyped.bin', unused, 'screen');
    expect(asset).toMatchObject({ id: 'screen', kind: 'image', name: 'untyped.bin', width: 64, height: 64 });
    expect(await Bun.file(staging).bytes()).toEqual(original);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://example.test/untyped.bin',
      'https://example.test/files/console',
    ]);
  } finally {
    fetch.mockRestore();
    await rm(root, { force: true, recursive: true });
  }
});

test('an HTTPS link cannot redirect an import to another protocol', async () => {
  const root = await directory();
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(null, { status: 302, headers: { location: 'http://example.test/sample' } }),
  );
  try {
    await expect(stageAsset(root, 'https://example.test/sample', unused)).rejects.toMatchObject({
      code: 'MEDIA_DOWNLOAD_FAILED',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    fetch.mockRestore();
    await rm(root, { force: true, recursive: true });
  }
});
