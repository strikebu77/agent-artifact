import { expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { artifactCli, directory, savedReport } from './helpers.ts';

test('a saved version 2 report can be read, edited and exported with its original media', async () => {
  const folder = await directory();
  const { ok, getAsset, markdown } = artifactCli(folder);
  try {
    const { id: artifactId, root } = await savedReport(folder);
    const outline = await ok(['outline', artifactId, '--depth', '3']);
    expect(outline).toMatchObject({
      title: 'Saved status report',
      type: 'artifact',
      children: [
        {
          id: 'evidence',
          children: [
            { id: 'summary', preview: 'A **saved** report.' },
            { id: 'console' },
            { id: 'snippet' },
            { id: 'review', children: [{ id: 'finding' }] },
          ],
        },
      ],
    });
    const original = await getAsset(artifactId, 'console-file');
    expect(original).toMatchObject({ name: 'console.png', kind: 'image', width: 32, height: 24 });
    const asset = Bun.file(join(root, 'assets', original.hash));
    const assetBytes = await asset.bytes();
    expect(new Bun.CryptoHasher('sha256').update(assetBytes).digest('hex')).toBe(original.hash);

    const html = join(folder, 'before.html');
    expect(await ok(['export', artifactId, '--format', 'html', '--out', html])).toMatchObject({
      revision: 2,
    });
    const contents = await Bun.file(html).text();
    expect(contents).toContain('alt="Console output"');
    expect(contents.startsWith('<!doctype html><html lang="en">')).toBe(true);
    expect(contents).toContain('data:image/webp;base64,');
    expect(contents).toContain('href="#code:snippet:11"');
    expect(contents).toContain('id="code:snippet:11"');
    expect(contents).toContain('href="#node:highlight"');
    expect(contents).toContain('<strong>saved</strong>');

    const code = await ok(['get', artifactId, '--id', 'snippet', '--lines', '2:2']);
    expect(code.value).toBe('start(port);');
    const edited = await ok([
      'update',
      artifactId,
      '--id',
      'snippet',
      '--if-revision',
      String(code.revision),
      '--field',
      'source',
      '--lines',
      '2:2',
      '--value',
      'serve(port);',
    ]);
    expect(edited).toMatchObject({ revision: 3, results: [{ id: 'snippet', revision: 2 }] });
    expect((await ok(['get', artifactId, '--id', 'snippet'])).data).toMatchObject({
      firstLine: 10,
      path: 'src/server.ts',
      source: 'const port = 8080;\nserve(port);\n',
    });
    expect(await asset.bytes()).toEqual(assetBytes);

    const out = join(folder, 'after');
    const report = await markdown(artifactId, '--out', out);
    expect(report.revision).toBe(3);
    const md = await Bun.file(report.entry).text();
    expect(md).toContain('const port = 8080;\nserve(port);\n');
    expect(md).toContain('](#node:snippet)');
    expect(md).toContain('](#node:highlight)');
    const image = /!\[Console output\]\((assets\/[^)]+)\)/.exec(md)?.[1];
    expect(image).toBeDefined();
    expect(await Bun.file(join(out, image!)).image().metadata()).toMatchObject({
      width: 32,
      height: 24,
      format: 'webp',
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}, 30000);
