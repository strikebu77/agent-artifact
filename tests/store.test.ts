import { expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { applyOperations } from '../src/store.ts';
import { artifactCli, directory, savedReport } from './helpers.ts';

test('a concurrent reader of the lock cannot turn a saved edit into an error', async () => {
  const folder = await directory();
  const { cli, ok } = artifactCli(folder);
  try {
    await ok(['create', 'report']);
    const reader = new Database(join(folder, '.artifacts', 'report', '.artifact-cache', 'lock.sqlite'));
    try {
      // Hold the shared lock another process can briefly acquire while trying to become a writer.
      reader.exec('BEGIN');
      reader.query('SELECT count(*) FROM sqlite_schema').get();
      const add = await cli(['add', 'report', 'section', '--id', 'summary', '--title', 'First']);
      expect(await ok(['get', 'report', '--id', 'summary'])).toMatchObject({ data: { title: 'First' } });
      expect(add).toMatchObject({ status: 0, body: { ok: true, revision: 2 } });
      await ok(['add', 'report', 'section', '--id', 'another', '--title', 'Second']);
    } finally {
      reader.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('a late manifest write failure rolls back new media and allows retrying the image command', async () => {
  const folder = await directory();
  const { ok, getAsset } = artifactCli(folder);
  try {
    const { id: artifactId, root } = await savedReport(folder);
    // Warm up the store so the before/after comparison includes its lock files.
    const updated = await ok([
      'update',
      artifactId,
      '--id',
      'summary',
      '--if-revision',
      '1',
      '--field',
      'text',
      '--value',
      'Before',
    ]);
    const manifest = Bun.file(join(root, 'artifact.json'));
    const previous = await manifest.text();
    const entries = (await readdir(root, { recursive: true })).sort();
    const existing = await getAsset(artifactId, 'console-file');
    const original = join(root, 'assets', existing.hash);
    const originalBytes = await Bun.file(original).bytes();
    const newImage = Uint8Array.from(await Bun.file(original).image().resize(16, 12).png().bytes());
    const hash = new Bun.CryptoHasher('sha256').update(newImage).digest('hex');
    const added = Bun.file(join(root, 'assets', hash));
    const operations = [
      { op: 'import', id: 'thumbnail-file', source: '-' },
      {
        op: 'add',
        type: 'image',
        parent: 'evidence',
        id: 'thumbnail',
        data: { asset: 'thumbnail-file', alt: 'Console thumbnail' },
      },
    ];
    const failure = Object.assign(new Error('Injected manifest write failure'), { code: 'ENOSPC' });
    const write = Bun.write;
    const writer = spyOn(Bun, 'write').mockImplementation(async (destination, data, options) => {
      const bytes: unknown = await Reflect.apply(write, Bun, [destination, data, options]);
      if (typeof bytes !== 'number') throw new Error('Bun.write did not return a byte count.');
      if (typeof destination === 'string' && dirname(destination) === root) {
        expect(await added.bytes()).toEqual(newImage);
        throw failure;
      }
      return bytes;
    });
    try {
      await expect(applyOperations(root, operations, () => new Blob([newImage]).stream())).rejects.toBe(
        failure,
      );
    } finally {
      writer.mockRestore();
    }

    expect(await manifest.text()).toBe(previous);
    expect((await readdir(root, { recursive: true })).sort()).toEqual(entries);
    expect(await Bun.file(original).bytes()).toEqual(originalBytes);

    const result = await ok(
      [
        'add',
        artifactId,
        'image',
        '--parent',
        'evidence',
        '--id',
        'thumbnail',
        '--source',
        '-',
        '--alt',
        'Console thumbnail',
      ],
      newImage,
    );
    expect(result.revision).toBe(updated.revision! + 1);
    expect(result.node).toMatchObject({ id: 'thumbnail' });
    const { asset } = (await ok(['get', artifactId, '--id', 'thumbnail'])).data as { asset: string };
    expect(result.asset).toMatchObject({ id: asset });
    expect((await getAsset(artifactId, asset)).hash).toBe(hash);
    await ok(['import', artifactId, original, '--id', 'console-copy']);
    expect((await getAsset(artifactId, 'console-copy')).hash).toBe(existing.hash);
    expect(await added.bytes()).toEqual(newImage);
    expect((await readdir(root, { recursive: true })).sort()).toEqual(
      [...entries, join('assets', hash)].sort(),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}, 15000);

test('invalid media or an invalid image parent leaves no staged file or manifest change', async () => {
  const folder = await directory();
  const { cli, ok, getAsset } = artifactCli(folder);
  try {
    const { id: artifactId, root } = await savedReport(folder);
    await ok([
      'update',
      artifactId,
      '--id',
      'summary',
      '--if-revision',
      '1',
      '--field',
      'text',
      '--value',
      'Before',
    ]);
    const manifest = Bun.file(join(root, 'artifact.json'));
    const previous = await manifest.text();
    const entries = (await readdir(root, { recursive: true })).sort();
    const asset = await getAsset(artifactId, 'console-file');
    const invalid = join(folder, 'empty.png');
    await Bun.write(invalid, '');
    expect(await cli(['import', artifactId, invalid])).toMatchObject({
      status: 1,
      body: { ok: false, error: { code: 'MEDIA_FORMAT' } },
    });
    expect(
      await cli([
        'add',
        artifactId,
        'image',
        '--alt',
        'Duplicate',
        '--source',
        join(root, 'assets', asset.hash),
      ]),
    ).toMatchObject({
      status: 1,
      body: { ok: false, error: { code: 'INVALID_PARENT' } },
    });
    expect(await manifest.text()).toBe(previous);
    const remaining = await readdir(root, { recursive: true });
    expect(remaining.sort()).toEqual(entries);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
