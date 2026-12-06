import { afterEach, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { cli, directory, fixture, ok } from './helpers.ts';

let folder: string;
beforeEach(async () => {
  folder = await directory();
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test('exports offline HTML and a Markdown bundle with annotated images', async () => {
  const root = await fixture(folder, true);
  const path = join(folder, 'output.html');
  const { bytes } = await ok(['export', root, '--format', 'html', '--out', path]);
  const file = Bun.file(path);
  const html = await file.text();
  expect(bytes).toBe(file.size);
  expect(html).toContain('data:image/webp;base64,');
  expect(html).toContain('data:video/webm;base64,');
  const video = /src="data:video\/webm;base64,([^"\s]+)"/.exec(html)?.[1];
  expect(video).toBeDefined();
  expect(Buffer.from(video!, 'base64').subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  expect(html).toContain('data-start="500" data-end="1000"');
  expect(html).toContain('stroke-dasharray=');
  expect(html).toContain('Export button');
  expect(html).toContain('artifact-mermaid');
  expect(html).toContain('id="diff:patch:after:c3JjLnRz:1"');
  expect(html).toContain('\\u003c/script>\\u003cimg src=x>');
  expect(html).not.toContain('<img src=x>');

  const out = join(folder, 'md');
  const report = await ok(['export', root, '--format', 'md', '--out', out]);
  const md = await Bun.file(report.entry).text();
  expect(md).toContain('```mermaid\nflowchart TD');
  expect(md).toContain('1. <a id="node:arrow"></a>Export button');
  expect(md).toContain('00:00.500–00:01');
  expect(md).toContain('```diff');
  const assets = [...md.matchAll(/\((assets\/[^)]+)\)/g)].map((match) => match[1]!);
  expect(assets.length).toBeGreaterThan(6);
  for (const asset of assets) expect(await Bun.file(join(out, asset)).exists()).toBe(true);
  const annotated = assets.find((asset) => asset.endsWith('.webp'))!;
  expect((await Bun.file(join(out, annotated)).image().metadata()).width).toBe(360);
  expect((await ok(['export', root, '--format', 'md', '--out', out])).bytes).toBe(report.bytes);
}, 30000);

test('large export is rejected before replacing the previous HTML', async () => {
  const root = await fixture(folder);
  const out = join(folder, 'limited.html');
  await Bun.write(out, 'previous');
  const result = await cli(['export', root, '--format', 'html', '--out', out, '--max-size', '100']);
  expect(result.body.error).toMatchObject({ code: 'EXPORT_TOO_LARGE', limit: 100 });
  expect(await Bun.file(out).text()).toBe('previous');
}, 30000);

test('supports importing an image on stdin and adding the block in one operation', async () => {
  const root = await fixture(folder);
  const png = await Bun.file(join(folder, 'capture.png')).bytes();
  const result = await ok(
    ['add', root, 'image', '--id', 'inline', '--alt', 'Inline PNG', '--source', '-'],
    png,
  );
  expect(result.asset.kind).toBe('image');
  expect((await ok(['get', root, '--id', 'inline'])).data.asset).toBe(result.asset.id);
});

test('video duration and reference integrity are enforced on edits', async () => {
  const root = await fixture(folder);
  const cue = await ok(['get', root, '--id', 'cue']);
  const invalid = await cli([
    'update',
    root,
    '--id',
    'cue',
    '--if-revision',
    String(cue.revision),
    '--field',
    'endMs',
    '--value-json',
    '10000',
  ]);
  expect(invalid.body.error.code).toBe('INVALID_TIMECODE');
  await ok([
    'update',
    root,
    '--id',
    'cue',
    '--if-revision',
    String(cue.revision),
    '--field',
    'endMs',
    '--unset',
  ]);
  expect((await ok(['get', root, '--id', 'cue'])).data.endMs).toBeUndefined();
  const arrow = await ok(['get', root, '--id', 'arrow']);
  const removal = await cli(['remove', root, '--id', 'arrow', '--if-revision', String(arrow.revision)]);
  expect(removal.body.error).toMatchObject({ code: 'NODE_NOT_FOUND', id: 'arrow' });
  expect((await ok(['get', root, '--id', 'arrow'])).id).toBe('arrow');
});
