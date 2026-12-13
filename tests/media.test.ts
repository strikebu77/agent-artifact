import { expect, spyOn, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaCommand, stageAsset } from '../src/media.ts';
import { directory } from './helpers.ts';

const unused = () => {
  throw new Error('Unexpected stdin read.');
};

test('media commands deliver the entire frame and handle a closed input pipe', async () => {
  const frame = new Uint8Array(1024 * 512 * 4).fill(77);
  frame[frame.length - 1] = 1;
  const hash = new Bun.CryptoHasher('sha256').update(frame).digest('hex');
  const input = [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    '1024x512',
    '-i',
    'pipe:0',
  ];
  const output = ['-c', 'copy', '-f', 'hash', '-hash', 'sha256', 'pipe:1'];
  expect((await mediaCommand('ffmpeg', [...input, ...output], frame)).trim()).toBe(`SHA256=${hash}`);

  // The tool can exit before it reads stdin. Only the structured media error should surface.
  await expect(mediaCommand('ffmpeg', ['-v', 'error', '-invalid-option'], frame)).rejects.toMatchObject({
    code: 'MEDIA_ERROR',
    details: { tool: 'ffmpeg' },
  });
});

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
    expect(fetch.mock.calls.map(([url]) => (url instanceof URL ? url.href : url))).toEqual([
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
