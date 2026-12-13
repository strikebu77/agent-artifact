import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { diffAnchor } from '../src/content.ts';
import { artifactCli, directory, savedReport } from './helpers.ts';

let folder: string;
let client: ReturnType<typeof artifactCli>;
beforeEach(async () => {
  folder = await directory();
  client = artifactCli(folder);
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test('validates a saved artifact without creating a cache or invoking media tools', async () => {
  const { id: artifactId, root } = await savedReport(folder);
  const manifest = Bun.file(join(root, 'artifact.json'));
  const before = await manifest.text();
  const response = await client.cli(['validate', artifactId], undefined, {
    ...Bun.env,
    ARTIFACT_FFMPEG: join(folder, 'unavailable-ffmpeg'),
    ARTIFACT_FFPROBE: join(folder, 'unavailable-ffprobe'),
  });
  expect(response).toEqual({ status: 0, body: { ok: true, revision: 2, issues: [] } });
  expect(await manifest.text()).toBe(before);
  expect((await readdir(root)).sort()).toEqual(['artifact.json', 'assets']);
});

test('validation, cached exports and duplicate imports reject damaged originals', async () => {
  const { id, root } = await savedReport(folder);
  const asset = await client.getAsset(id, 'console-file');
  const original = join(root, 'assets', asset.hash);
  const bytes = await Bun.file(original).bytes();
  const clean = join(folder, 'clean.png');
  await Bun.write(clean, bytes);
  const manifest = Bun.file(join(root, 'artifact.json'));
  const before = await manifest.text();
  const path = join(folder, 'published.html');
  await client.ok(['export', id, '--format', 'html', '--out', path]);
  const published = await Bun.file(path).bytes();
  for (const damaged of [new Uint8Array(), new Uint8Array(bytes.length)]) {
    await Bun.write(original, damaged);
    expect(await client.cli(['validate', id])).toMatchObject({
      status: 1,
      body: { error: { code: 'VALIDATION_FAILED', issues: [{ code: 'ASSET_CORRUPT', id: asset.id }] } },
    });
    expect(await client.cli(['export', id, '--format', 'html', '--out', path])).toMatchObject({
      status: 1,
      body: { error: { code: 'ASSET_CORRUPT', id: asset.id } },
    });
    expect(await client.cli(['import', id, clean, '--id', 'copy'])).toMatchObject({
      status: 1,
      body: { error: { code: 'ASSET_CORRUPT', operation: 1 } },
    });
    expect(await Bun.file(original).bytes()).toEqual(damaged);
    expect(await manifest.text()).toBe(before);
    expect(await Bun.file(path).bytes()).toEqual(published);
  }
  await rm(original);
  await client.ok(['import', id, clean, '--id', 'copy']);
  expect(await Bun.file(original).bytes()).toEqual(bytes);
  await client.ok(['validate', id]);
});

test('a node and an asset cannot share an ID after a manual edit', async () => {
  const { id, root } = await savedReport(folder);
  const manifest = Bun.file(join(root, 'artifact.json'));
  const doc = await manifest.json();
  doc.assets.summary = { ...doc.assets['console-file'], id: 'summary' };
  await Bun.write(manifest, JSON.stringify(doc));

  const conflict = { code: 'DUPLICATE_ID', id: 'summary' };
  expect(await client.cli(['validate', id])).toMatchObject({
    status: 1,
    body: { error: { code: 'VALIDATION_FAILED', revision: doc.revision, issues: [conflict] } },
  });
  for (const args of [
    ['get', id, '--id', 'summary'],
    ['outline', id, '--id', 'summary'],
    ['export', id, '--format', 'html'],
    ['remove', id, '--id', 'summary', '--if-revision', '1'],
  ]) {
    expect(await client.cli(args)).toMatchObject({ status: 1, body: { error: conflict } });
  }
  expect(await manifest.text()).toBe(JSON.stringify(doc));
});

test('reports independent export, reference, and original-file issues together', async () => {
  const { id: artifactId, root } = await savedReport(folder);
  const manifest = Bun.file(join(root, 'artifact.json'));
  const doc = await manifest.json();
  const patch = 'diff --git a/src.ts b/src.ts\n--- a/src.ts\n+++ b/src.ts\n@@ -1 +1 @@\n-slow\n+fast\n';
  const validDiff = diffAnchor('patch', 'after', 'src.ts', 1);
  const invalidDiff = diffAnchor('patch', 'after', 'src.ts', 2);
  doc.nodes.root.children.push('comparison', 'patch');
  doc.nodes.comparison = { id: 'comparison', type: 'compare', revision: 1, children: ['before'], data: {} };
  doc.nodes.before = {
    id: 'before',
    type: 'image',
    revision: 1,
    children: [],
    data: { asset: 'console-file', alt: 'Before' },
  };
  doc.nodes.patch = { id: 'patch', type: 'diff', revision: 1, children: [], data: { patch } };
  doc.nodes.summary.data.text = [
    '[missing](#node:missing)',
    '[bad line](#code:snippet:9)',
    `[bad diff](#${invalidDiff})`,
    '[good node](#node%3Ahighlight)',
    '[good line](#code:snippet:11)',
    `[good diff](#${validDiff})`,
    '[external](https://example.invalid/)',
    '[viewer heading](#evidence)',
    '`[literal](#node:ignored)`',
  ].join(' ');
  doc.nodes.finding.data.references = [{ target: 'missing' }, { target: 'snippet', line: 9 }];
  const original = doc.assets['console-file'];
  await rm(join(root, 'assets', original.hash));
  const directoryHash = 'a'.repeat(64);
  await mkdir(join(root, 'assets', directoryHash));
  doc.assets['archive-file'] = { ...original, id: 'archive-file', hash: directoryHash, name: 'archive.png' };
  await Bun.write(manifest, JSON.stringify(doc));

  const response = await client.cli(['validate', artifactId]);
  expect(response).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'VALIDATION_FAILED', revision: doc.revision } },
  });
  expect(response.body.error?.issues).toHaveLength(8);
  expect(response.body.error?.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: 'COMPARE_ITEMS', id: 'comparison' }),
      ...['#node:missing', '#code:snippet:9', `#${invalidDiff}`].map((href) =>
        expect.objectContaining({ code: 'INVALID_LINK_TARGET', id: 'summary', field: 'text', href }),
      ),
      expect.objectContaining({
        code: 'NODE_NOT_FOUND',
        id: 'finding',
        field: 'references',
        index: 0,
        target: 'missing',
      }),
      expect.objectContaining({
        code: 'INVALID_REFERENCE',
        id: 'finding',
        field: 'references',
        index: 1,
        line: 9,
      }),
      expect.objectContaining({ code: 'ASSET_MISSING', id: 'console-file', name: 'console.png' }),
      expect.objectContaining({ code: 'ASSET_MISSING', id: 'archive-file', name: 'archive.png' }),
    ]),
  );
  expect(await manifest.text()).toBe(JSON.stringify(doc));
});

test('handles broken trees and reports manifest read or schema errors', async () => {
  const { id: artifactId, root } = await savedReport(folder);
  const path = join(root, 'artifact.json');
  const doc = await Bun.file(path).json();
  doc.nodes.evidence.children.push('evidence', 'missing');
  doc.nodes.detached = {
    id: 'detached',
    type: 'section',
    revision: 1,
    children: [],
    data: { title: 'Detached' },
  };
  await Bun.write(path, JSON.stringify(doc));
  expect(await client.cli(['validate', artifactId])).toMatchObject({
    status: 1,
    body: {
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        issues: [
          { code: 'NODE_NOT_FOUND', id: 'missing', parent: 'evidence' },
          { code: 'INVALID_TREE', id: 'evidence' },
          { code: 'INVALID_TREE', nodes: ['detached'] },
        ],
      },
    },
  });
  expect(await client.cli(['validate', 'missing'])).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'ARTIFACT_NOT_FOUND' } },
  });
  await Bun.write(path, '{');
  expect(await client.cli(['validate', artifactId])).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'INVALID_JSON' } },
  });
  await Bun.write(path, JSON.stringify({ ...doc, schemaVersion: 999 }));
  expect(await client.cli(['validate', artifactId])).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'INVALID_DATA', issues: [{ path: ['schemaVersion'] }] } },
  });
});
