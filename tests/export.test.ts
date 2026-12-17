import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { link, mkdir, readdir, rm, symlink } from 'node:fs/promises';
import { z } from 'zod';
import { mediaCommand } from '../src/media.ts';
import { exportArtifact } from '../src/render/export.ts';
import { artifactCli, directory, fixture, savedReport } from './helpers.ts';

let folder: string;
let client: ReturnType<typeof artifactCli>;
beforeEach(async () => {
  folder = await directory();
  client = artifactCli(folder);
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test('export protects originals and the manifest through filesystem aliases', async () => {
  const { id, root } = await savedReport(folder);
  const manifest = join(root, 'artifact.json');
  const before = await Bun.file(manifest).text();
  const alias = join(folder, 'alias');
  const cache = join(root, '.artifact-cache');
  await symlink(root, alias);
  await mkdir(cache);
  await symlink(cache, join(folder, 'cache'));
  await link(manifest, join(folder, 'hardlink'));
  const original = join(root, 'assets', (await client.getAsset(id, 'console-file')).hash);
  const bytes = await Bun.file(original).bytes();
  const blocked = async (path: string, format = 'html') => {
    const result = await client.cli(['export', id, '--format', format, '--out', path]);
    expect(result).toMatchObject({ status: 1, body: { error: { code: 'INVALID_OUTPUT', path } } });
  };
  await blocked(manifest);
  await blocked(join(alias, 'artifact.json'));
  await blocked(join(folder, 'hardlink'));
  await blocked(join(alias, 'assets', 'new', 'artifact.html'));
  await blocked(join(folder, 'cache', 'nested'), 'md');
  await blocked(alias, 'md');
  const otherCase = join(root, 'Artifact.json');
  if (await Bun.file(otherCase).exists()) await blocked(otherCase);
  const out = join(folder, 'bundle');
  await mkdir(out);
  await symlink(join(root, 'assets'), join(out, 'assets'));
  await blocked(out, 'md');
  expect(await Bun.file(manifest).text()).toBe(before);
  expect(await Bun.file(original).bytes()).toEqual(bytes);
  expect(await readdir(cache)).toEqual([]);
  expect(await readdir(join(root, 'assets'))).toHaveLength(1);
  await client.ok(['export', id, '--format', 'html', '--out', join(alias, 'exports', 'safe.html')]);
  expect(await Bun.file(join(root, 'exports', 'safe.html')).exists()).toBe(true);
});

test('reserved directory names respect filesystem case rules even before creation', async () => {
  await client.ok(['create', 'report']);
  const root = join(folder, '.artifacts', 'report');
  await rm(join(root, '.artifact-cache'), { recursive: true });
  const alias = join(folder, 'alias');
  await symlink(root, alias);
  const foldsCase = await Bun.file(join(root, 'ARTIFACT.JSON')).exists();
  for (const [format, path] of [
    ['html', join(alias, 'ASSETS')],
    ['md', join(alias, '.Artifact-Cache', 'bundle')],
  ] as const) {
    const result = await client.cli(['export', 'report', '--format', format, '--out', path]);
    if (foldsCase)
      expect(result).toMatchObject({ status: 1, body: { error: { code: 'INVALID_OUTPUT', path } } });
    else expect(result).toMatchObject({ status: 0, body: { ok: true, path } });
  }
  if (foldsCase) expect(await readdir(root)).toEqual(['artifact.json']);
});

function expectBarChart(svg: string) {
  const bars = [...svg.matchAll(/<rect\b([^>]*)>\s*<title>([^<]+)<\/title>\s*<\/rect>/g)].map(
    ([, attributes = '', label]) => {
      const values = Object.fromEntries(
        [...attributes.matchAll(/\b(x|y|width|height)="([^"]+)"/g)].map(
          ([, name, value]) => [name!, value!] as const,
        ),
      );
      return {
        label,
        x: Number(values.x),
        y: Number(values.y),
        width: Number(values.width),
        height: Number(values.height),
      };
    },
  );
  // The missing value has no bar. Positive and negative bars extend from the same zero line.
  expect(bars.map(({ label }) => label)).toEqual(['Measured: 1, 1', 'Measured: 3, -2']);
  const [positive, negative] = bars;
  expect(positive!.x).toBeLessThan(negative!.x);
  expect(positive!.width).toBeGreaterThan(0);
  expect(negative!.width).toBeCloseTo(positive!.width);
  expect(positive!.height).toBeGreaterThan(0);
  expect(negative!.height / positive!.height).toBeCloseTo(2);
  expect(positive!.y + positive!.height).toBeCloseTo(negative!.y);
}

async function decodeRgb(path: string, output: string) {
  await mediaCommand('ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-i',
    path,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    output,
  ]);
  return Bun.file(output).bytes();
}

test('HTML embeds a deterministic favicon for the exported report version', async () => {
  const artifactId = 'source';
  await client.ok(['create', artifactId, '--title', 'Report']);
  async function exportIcon(filename: string) {
    const out = join(folder, filename);
    await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
    const html = await Bun.file(out).text();
    expect(html).not.toContain('data:font/');
    expect(html).not.toContain('@font-face');
    expect(html).not.toContain('Geist');
    const encoded = /<link rel="icon"[^>]+href="data:image\/svg\+xml;base64,([^"]+)"/.exec(html)?.[1];
    expect(encoded).toBeDefined();
    const svg = Buffer.from(encoded!, 'base64').toString('utf8');
    expect(html).toContain(`</h1>${svg}</div>`);
    return svg;
  }

  const original = await exportIcon('artifact.html');
  expect(original).toMatch(/^<svg\b[^>]*viewBox="0 0 9 9"[^>]*>.*<\/svg>$/);
  expect(
    [...original.matchAll(/<(?:rect|circle)\b[^>]* transform="translate\(([^)]+)\)"/g)].map(
      ([, offset]) => offset,
    ),
  ).toEqual([
    '0 0',
    '3.125 0',
    '6.25 0',
    '0 3.125',
    '3.125 3.125',
    '6.25 3.125',
    '0 6.25',
    '3.125 6.25',
    '6.25 6.25',
  ]);
  expect(original).toContain('<rect width="2.75" height="2.75" transform=');
  expect(original).not.toContain('fill="transparent"');
  expect(await exportIcon('copy.html')).toBe(original);
  await client.ok(['add', artifactId, 'section', '--id', 'notes', '--title', 'New notes']);
  expect(await exportIcon('artifact.html')).not.toBe(original);
});

test('HTML contents follow the section hierarchy and link to stable section IDs', async () => {
  const artifactId = 'source';
  const out = join(folder, 'artifact.html');
  await client.ok(['create', artifactId, '--title', 'Report']);
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  expect(await Bun.file(out).text()).not.toContain('<nav');

  await client.add(artifactId, 'section', undefined, 'first', { title: 'Findings & notes' });
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  const single = await Bun.file(out).text();
  expect(single).not.toContain('<nav');
  expect(single).not.toContain("querySelector('.report-contents')");
  expect(single).toContain('<section id="node:first">');
  await client.add(artifactId, 'section', 'first', 'child', { title: '<Follow-up>' });
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  expect(await Bun.file(out).text()).toContain('<nav class="report-contents"');
  await client.add(artifactId, 'text', 'first', 'summary', { title: 'Summary', text: 'Notes' });
  await client.add(artifactId, 'section', undefined, 'second', { title: 'Findings & notes' });
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  const html = await Bun.file(out).text();
  const contents = /<nav class="report-contents" aria-label="Contents">(.*?)<\/nav>/s.exec(html)?.[1];
  expect(contents).toBe(
    '<ul><li><a href="#node:first">Findings &amp; notes</a><ul>' +
      '<li><a href="#node:child">&lt;Follow-up&gt;</a></li></ul></li>' +
      '<li><a href="#node:second">Findings &amp; notes</a></li></ul>',
  );
  for (const [id, tag, title] of [
    ['first', 'h2', 'Findings &amp; notes'],
    ['child', 'h3', '&lt;Follow-up&gt;'],
    ['second', 'h2', 'Findings &amp; notes'],
  ]) {
    expect(html).toContain(`<section id="node:${id}">`);
    expect(html).toContain(`<${tag}><a class="section-permalink" href="#node:${id}">${title}</a></${tag}>`);
  }
  expect(html).toContain('<h1><a class="section-permalink" href="#node:root">Report</a></h1>');
});

test('Markdown exposes referenced line anchors once without modifying code or diff fences', async () => {
  const { id } = await savedReport(folder);
  const patch = '--- a/src.ts\n+++ b/src.ts\n@@ -1 +1 @@\n-x\n+y\n';
  const diff = 'diff:patch:after:c3JjLnRz:1';
  await client.ok([
    'update',
    id,
    '--id',
    'root',
    '--field',
    'description',
    '--if-revision',
    '4',
    '--value',
    '[code](#code%3Asnippet%3A11)',
  ]);
  await client.add(id, 'diff', 'evidence', 'patch', { patch });
  await client.add(id, 'text', 'evidence', undefined, {
    text: '[line](#code:snippet:11) `[literal](#code:snippet:10)`',
  });
  await client.add(id, 'list', 'evidence', 'links');
  await client.add(id, 'item', 'links', undefined, { text: `[change](#${diff})` });
  await client.ok(['validate', id]);
  const { entry } = await client.markdown(id);
  const md = await Bun.file(entry).text();
  const out = join(folder, 'links.html');
  await client.ok(['export', id, '--format', 'html', '--out', out]);
  const html = await Bun.file(out).text();
  expect(html).toContain(`id="${diff}"`);
  expect(html).not.toContain('id="diff:patch:before:');
  for (const fragment of ['code:snippet:11', diff]) {
    expect(md).toContain(`](#${fragment})`);
    expect(md.split(`<a id="${fragment}"></a>`)).toHaveLength(2);
  }
  expect(md).not.toContain('id="code:snippet:10"');
  expect(md).toContain('```ts\nconst port = 8080;\nstart(port);\n```');
  expect(md).toContain('```diff\n' + patch + '```');
});

test('built-in link targets must exist at export time but can be added later while editing', async () => {
  const id = 'links';
  await client.ok(['create', id]);
  await client.ok(['add', id, 'section', '--id', 'main', '--title', 'Main']);
  await client.ok([
    'add',
    id,
    'text',
    '--parent',
    'main',
    '--text',
    '[line](#code:future:1) [viewer](#code)',
  ]);
  for (const format of ['md', 'html']) {
    expect(await client.cli(['export', id, '--format', format])).toMatchObject({
      status: 1,
      body: { error: { code: 'INVALID_LINK_TARGET', href: '#code:future:1' } },
    });
  }
  await client.ok(['add', id, 'code', '--parent', 'main', '--id', 'future', '--input', '-'], 'line');
  await client.ok(['export', id, '--format', 'html']);
});

test('exports offline HTML and a Markdown bundle with annotated images', async () => {
  const artifactId = await fixture(folder, true);
  await client.add(artifactId, 'cue', 'movie', 'cue-tied', { startMs: 500, description: 'Same start' });
  await client.add(artifactId, 'cue', 'movie', 'cue-early', { startMs: 0, description: 'Earlier start' });
  const cueIds = /id="node:cue(?:-tied|-early)?"/g;
  const expectedCueOrder = ['cue-early', 'cue', 'cue-tied'].map((id) => `id="node:${id}"`);
  const path = join(folder, 'output.html');
  const { bytes } = await client.ok(['export', artifactId, '--format', 'html', '--out', path]);
  const file = Bun.file(path);
  const html = await file.text();
  expect(bytes).toBe(file.size);
  expect(html.match(/data:image\/webp;base64,/g)).toHaveLength(1);
  expect(html.match(/data-media-ref="media:screen"/g)).toHaveLength(2);
  expect(html).toContain('data:video/webm;base64,');
  const video = /src="data:video\/webm;base64,([^"\s]+)"/.exec(html)?.[1];
  expect(video).toBeDefined();
  expect(Buffer.from(video!, 'base64').subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  expect(html).toContain('data-start="500" data-end="1000"');
  expect(Array.from(html.matchAll(cueIds), ([id]) => id)).toEqual(expectedCueOrder);
  expect(html).toContain('stroke-dasharray=');
  expect(html).toContain('Export button');
  for (const target of ['diff:patch:after:c3JjLnRz:1', 'node:arrow', 'node:cue']) {
    expect(html).toContain(`href="#${target}"`);
    expect(html.match(new RegExp(`\\bid="${target}"`, 'g'))).toHaveLength(1);
  }
  expect(html).toMatch(/id="diff:patch:after:c3JjLnRz:1"[^>]*>1<\/span><\/span>\+fast/);
  expect(html).not.toContain('data-code-source');
  expect(html.match(/&lt;\/script&gt;&lt;img src=x&gt;/g)).toHaveLength(1);
  expect(html).not.toContain('<img src=x>');
  expectBarChart(/<svg\b[^>]*>\s*<title>bar<\/title>[\s\S]*?<\/svg>/.exec(html)?.[0] ?? '');

  await client.ok(
    ['add', artifactId, 'mermaid', '--parent', 'evidence', '--id', 'diagram', '--input', '-'],
    'flowchart TD\n  A[Start] --> B[Export]',
  );
  const out = join(folder, 'md');
  const report = await client.markdown(artifactId, '--out', out);
  const md = await Bun.file(report.entry).text();
  expect(md).toContain('```mermaid\nflowchart TD');
  expect(md).toContain('1. <a id="node:arrow"></a>Export button');
  expect(md).toContain('00:00.500–00:01');
  expect(Array.from(md.matchAll(cueIds), ([id]) => id)).toEqual(expectedCueOrder);
  expect(md).toContain('```diff');
  expect(md).toContain('[src\\.ts:1 (after)](#node:patch)');
  for (const target of ['patch', 'arrow', 'cue']) {
    expect(md).toContain(`](#node:${target})`);
    expect(md).toContain(`<a id="node:${target}"></a>`);
  }
  const assets = [...md.matchAll(/\((assets\/[^)]+)\)/g)].map((match) => match[1]!);
  expect(assets.length).toBeGreaterThan(6);
  for (const asset of assets) expect(await Bun.file(join(out, asset)).exists()).toBe(true);
  const clip = /\[Video\]\((assets\/[^)]+\.webm)\)/.exec(md)?.[1];
  expect(clip).toBeDefined();
  const probeOutput = await mediaCommand('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_name,width,height,channels:format=duration',
    '-of',
    'json',
    join(out, clip!),
  ]);
  const probe = z
    .object({ streams: z.array(z.unknown()), format: z.object({ duration: z.string() }) })
    .parse(JSON.parse(probeOutput));
  expect(probe.streams).toEqual([
    { codec_name: 'vp9', width: 360, height: 200 },
    { codec_name: 'opus', channels: 2 },
  ]);
  expect(Number(probe.format.duration)).toBeCloseTo(2, 1);
  const bar = /!\[bar\]\((assets\/[^)]+)\)/.exec(md)?.[1];
  expect(bar).toBeDefined();
  expectBarChart(await Bun.file(join(out, bar!)).text());
  expect(md).toContain('| Measured | 2 | — |');
  expect(md).toContain('| Measured | 3 | -2 |');

  const annotated = /!\[Export button\]\((assets\/[^)]+)\)/.exec(md)?.[1];
  const original = /!\[Before\]\((assets\/[^)]+)\)/.exec(md)?.[1];
  expect(annotated).toBeDefined();
  expect(original).toBeDefined();
  const width = 360;
  const height = 200;
  expect(await Bun.file(join(out, annotated!)).image().metadata()).toMatchObject({ width, height });
  const [plain, marked] = await Promise.all([
    decodeRgb(join(out, original!), join(folder, 'original.rgb')),
    decodeRgb(join(out, annotated!), join(folder, 'annotated.rgb')),
  ]);
  expect(plain).toHaveLength(width * height * 3);
  expect(marked).toHaveLength(plain.length);

  // The white line crosses this region halfway from (36, 40) to (252, 120).
  let visiblePixels = 0;
  for (let y = 70; y < 90; y++) {
    for (let x = 130; x < 155; x++) {
      const offset = (y * width + x) * 3;
      if (marked[offset]! > 220 && marked[offset + 1]! > 220 && plain[offset]! < 32) visiblePixels++;
    }
  }
  expect(visiblePixels).toBeGreaterThan(10);
  const background = marked.subarray(0, width * 10 * 3);
  expect(background.every((value, index) => Math.abs(value - plain[index]!) <= 4)).toBe(true);
  expect((await client.markdown(artifactId, '--out', out)).bytes).toBe(report.bytes);
}, 30000);

test('a rejected asynchronous write leaves the previous HTML in place', async () => {
  const { root } = await savedReport(folder);
  const path = join(folder, 'published.html');
  await Bun.write(path, 'Previous report');
  const failure = new Error('Pending write failed');
  const prototype = Object.getPrototypeOf(Bun.file(path)) as Bun.BunFile;
  const mock = spyOn(prototype, 'writer').mockImplementationOnce(function (this: Bun.BunFile, options) {
    // The one-shot mock is consumed. Open the real temporary file and fail its first write.
    const sink = this.writer(options);
    Object.defineProperty(sink, 'write', { value: () => Promise.reject(failure) });
    return sink;
  });
  try {
    await expect(exportArtifact(root, 'html', path)).rejects.toBe(failure);
  } finally {
    mock.mockRestore();
  }
  expect(await Bun.file(path).text()).toBe('Previous report');
  expect(await readdir(folder)).not.toContainEqual(expect.stringMatching(/\.tmp$/));
});

test('exceeding the size limit during video embedding preserves the previous HTML', async () => {
  const artifactId = await fixture(folder);
  const out = join(folder, 'limited.html');
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  const previous = Buffer.from(await Bun.file(out).bytes());
  const videoPrefix = 'data:video/webm;base64,';
  const videoStart = previous.indexOf(videoPrefix);
  expect(videoStart).toBeGreaterThan(-1);
  const limit = videoStart + videoPrefix.length + 16;
  const result = await client.cli([
    'export',
    artifactId,
    '--format',
    'html',
    '--out',
    out,
    '--max-size',
    String(limit),
  ]);
  expect(result.body.error).toMatchObject({ code: 'EXPORT_TOO_LARGE', limit });
  expect(previous.equals(await Bun.file(out).bytes())).toBe(true);
}, 30000);

test('concurrent first exports can publish the same new Markdown directory', async () => {
  await client.ok(['create', 'report', '--title', 'First publication']);
  const root = join(folder, '.artifacts', 'report');
  const out = join(folder, 'bundle');
  const publications = await Promise.allSettled(
    Array.from({ length: 8 }, () => exportArtifact(root, 'md', out)),
  );
  const index = Bun.file(join(out, 'index.md'));
  expect(await index.text()).toContain('# First publication');
  for (const result of publications) {
    expect(result).toMatchObject({ status: 'fulfilled', value: { path: out, bytes: index.size } });
  }
  expect((await readdir(folder)).sort()).toEqual(['.artifacts', 'bundle']);
});

test('Markdown republishing drops obsolete generated assets and preserves unrelated files', async () => {
  const id = 'r';
  await client.ok(['create', id]);
  await client.ok(['add', id, 'section', '--id', 'main', '--title', 'Main']);
  const userFile = 'assets/' + 'a'.repeat(64) + '.svg';
  await client.ok(
    ['add', id, 'code', '--parent', 'main', '--id', 'sample', '--input', '-'],
    `![example](${userFile})`,
  );
  const chart = { kind: 'line', title: 'Chart', description: 'Data', series: [] };
  await client.ok(['add', id, 'chart', '--parent', 'main', '--id', 'plot', '--data', JSON.stringify(chart)]);
  const args = ['export', id, '--format', 'md'];
  const { path, entry } = await client.markdown(id);
  const assets = join(path, 'assets');
  const [generated] = await readdir(assets);
  expect(generated).toEndWith('.svg');
  await Bun.write(join(path, userFile), 'User SVG');
  await Bun.write(join(path, 'notes.txt'), 'Private notes');
  await client.ok(['remove', id, '--id', 'plot', '--if-revision', '1']);
  await client.ok(['remove', id, '--id', 'sample', '--if-revision', '1']);
  expect((await client.cli([...args, '--max-size', '1'])).body.error?.code).toBe('EXPORT_TOO_LARGE');
  expect(await Bun.file(join(assets, generated!)).exists()).toBe(true);
  const result = await client.markdown(id, '--max-size', '64');
  expect(result.bytes).toBe(Bun.file(entry).size);
  expect(await readdir(assets)).toEqual([userFile.slice('assets/'.length)]);
  expect(await Bun.file(join(path, userFile)).text()).toBe('User SVG');
  expect(await Bun.file(join(path, 'notes.txt')).text()).toBe('Private notes');
});

test('Markdown republishing removes a deleted video while retaining shared images', async () => {
  const id = await fixture(folder);
  const { entry, path } = await client.markdown(id);
  const before = await Bun.file(entry).text();
  const video = /\((assets\/\w+\.webm)\)/.exec(before)![1]!;
  const image = /\((assets\/\w+\.webp)\)/.exec(before)![1]!;
  expect(await Bun.file(join(path, video)).exists()).toBe(true);
  for (const node of ['review', 'movie']) await client.ok(['remove', id, '--id', node, '--if-revision', '2']);
  await client.markdown(id);
  expect(await Bun.file(join(path, video)).exists()).toBe(false);
  expect(await Bun.file(join(path, image)).exists()).toBe(true);
}, 30000);

test('the Markdown size limit counts media and preserves an existing bundle', async () => {
  const artifactId = await fixture(folder);
  const out = join(folder, 'published');
  const report = await client.markdown(artifactId, '--out', out);
  const entries = (await readdir(join(out, 'assets'))).sort();
  const existing = await Promise.all(entries.map((name) => Bun.file(join(out, 'assets', name)).bytes()));
  const md = await Bun.file(report.entry).text();

  // This limit fits index.md by itself, and only exceeds the limit once assets are counted.
  const limit = report.bytes - 1;
  expect(Buffer.byteLength(md)).toBeLessThan(limit);
  const result = await client.cli([
    'export',
    artifactId,
    '--format',
    'md',
    '--out',
    out,
    '--max-size',
    String(limit),
  ]);
  expect(result).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'EXPORT_TOO_LARGE', bytes: report.bytes, limit } },
  });
  expect(await Bun.file(report.entry).text()).toBe(md);
  expect((await readdir(join(out, 'assets'))).sort()).toEqual(entries);
  expect(await Promise.all(entries.map((name) => Bun.file(join(out, 'assets', name)).bytes()))).toEqual(
    existing,
  );
}, 30000);

test('export reports a missing original and preserves the published HTML even with a warm cache', async () => {
  const { id: artifactId, root } = await savedReport(folder);
  const out = join(folder, 'published.html');
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  const before = await Bun.file(out).bytes();
  const original = await client.getAsset(artifactId, 'console-file');
  await rm(join(root, 'assets', original.hash));

  expect(await client.cli(['export', artifactId, '--format', 'html', '--out', out])).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'ASSET_MISSING', id: 'console-file', name: 'console.png' } },
  });
  expect(await Bun.file(out).bytes()).toEqual(before);
  expect((await readdir(folder)).sort()).toEqual(['.artifacts', 'published.html']);
});

test('Markdown reuses an annotated WebP until the annotation changes visually', async () => {
  const { id: artifactId } = await savedReport(folder);
  const exportArgs = ['export', artifactId, '--format', 'md', '--out'];
  const updateArgs = ['update', artifactId, '--id', 'highlight'];
  async function image(out: string) {
    const text = await Bun.file(join(out, 'index.md')).text();
    const relative = /!\[Console output\]\((assets\/[^)]+\.webp)\)/.exec(text)?.[1];
    expect(relative).toBeDefined();
    return { text, bytes: await Bun.file(join(out, relative!)).bytes() };
  }

  const first = join(folder, 'first');
  await client.ok([...exportArgs, first]);
  const original = await image(first);
  await client.ok([...updateArgs, '--if-revision', '1', '--field', 'description', '--value', 'Edited note']);
  const second = join(folder, 'second');
  expect(
    await client.cli([...exportArgs, second], undefined, {
      ...Bun.env,
      ARTIFACT_FFMPEG: join(folder, 'unavailable-ffmpeg'),
    }),
  ).toMatchObject({ status: 0, body: { ok: true } });
  const edited = await image(second);
  expect(edited.text).toContain('Edited note');
  expect(edited.bytes).toEqual(original.bytes);

  await client.ok([...updateArgs, '--if-revision', '2', '--field', 'style.color', '--value', 'red']);
  await client.ok([...exportArgs, second]);
  expect((await image(second)).bytes).not.toEqual(original.bytes);
});

test('a comparison can be edited in stages and exports only with exactly two images', async () => {
  const { id: artifactId, root } = await savedReport(folder);
  const image = (id: string) => [
    'add',
    artifactId,
    'image',
    '--parent',
    'comparison',
    '--id',
    id,
    '--asset',
    'console-file',
    '--alt',
    id,
  ];
  await client.add(artifactId, 'compare', 'evidence', 'comparison');
  await client.ok(image('before'));
  for (const format of ['html', 'md']) {
    expect(
      await client.cli(['export', artifactId, '--format', format, '--out', join(folder, format)]),
    ).toMatchObject({
      status: 1,
      body: { ok: false, error: { code: 'COMPARE_ITEMS', id: 'comparison' } },
    });
  }
  await client.ok(image('after'));
  const manifest = Bun.file(join(root, 'artifact.json'));
  const before = await manifest.text();
  expect(await client.cli(image('extra'))).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'COMPARE_ITEMS', id: 'comparison' } },
  });
  expect(await manifest.text()).toBe(before);
  const out = join(folder, 'comparison.html');
  await client.ok(['export', artifactId, '--format', 'html', '--out', out]);
  const html = await Bun.file(out).text();
  expect(html).toContain('<artifact-compare id="node:comparison" class="block">');
  expect(html).not.toContain('<input data-compare-slider');
  expect(html).toContain('alt="before"');
  expect(html).toContain('alt="after"');
  const md = await Bun.file((await client.markdown(artifactId)).entry).text();
  for (const title of ['Before', 'After']) {
    expect(html).toContain(`<h3>${title}</h3>`);
    expect(md).toContain(`\n### ${title}\n`);
  }
});

test('supports importing an image on stdin and adding the block in one operation', async () => {
  const artifactId = await fixture(folder);
  const png = await Bun.file(join(folder, 'capture.png')).bytes();
  const result = await client.ok(
    [
      'add',
      artifactId,
      'image',
      '--parent',
      'evidence',
      '--id',
      'inline',
      '--alt',
      'Inline PNG',
      '--source',
      '-',
    ],
    png,
  );
  const asset = z.looseObject({ id: z.string(), kind: z.literal('image') }).parse(result.asset);
  expect((await client.ok(['get', artifactId, '--id', 'inline'])).data).toMatchObject({ asset: asset.id });
});

test('video duration and reference integrity are enforced on edits', async () => {
  const artifactId = await fixture(folder);
  const cue = await client.ok(['get', artifactId, '--id', 'cue']);
  const invalid = await client.cli([
    'update',
    artifactId,
    '--id',
    'cue',
    '--if-revision',
    String(cue.revision),
    '--field',
    'endMs',
    '--value-json',
    '10000',
  ]);
  expect(invalid.body.error?.code).toBe('INVALID_TIMECODE');
  await client.ok([
    'update',
    artifactId,
    '--id',
    'cue',
    '--if-revision',
    String(cue.revision),
    '--field',
    'endMs',
    '--unset',
  ]);
  expect((await client.ok(['get', artifactId, '--id', 'cue'])).data).not.toHaveProperty('endMs');
  const arrow = await client.ok(['get', artifactId, '--id', 'arrow']);
  const removal = await client.cli([
    'remove',
    artifactId,
    '--id',
    'arrow',
    '--if-revision',
    String(arrow.revision),
  ]);
  expect(removal.body.error).toMatchObject({ code: 'NODE_NOT_FOUND', id: 'arrow' });
  expect((await client.ok(['get', artifactId, '--id', 'arrow'])).id).toBe('arrow');
});

test('aliases of an original share a lossless embedding even when a plain image is first', async () => {
  const { id, root } = await savedReport(folder);
  const asset = await client.getAsset(id, 'console-file');
  await client.ok(['import', id, join(root, 'assets', asset.hash), '--id', 'alias']);
  await client.ok([
    'add',
    id,
    'image',
    '--parent',
    'evidence',
    '--before',
    'console',
    '--id',
    'plain',
    '--asset',
    'alias',
    '--alt',
    'Plain',
  ]);
  const out = join(folder, 'report.html');
  await client.ok(['export', id, '--format', 'html', '--out', out]);
  const html = await Bun.file(out).text();
  expect(html.match(/data:image\/webp;base64,/g)).toHaveLength(1);
  expect(html).toContain('id="media:plain" src="data:image/webp');
  expect(html).toContain('data-media-ref="media:plain"');
  expect(html).toContain('id="node:highlight"');
  const prepared = (await readdir(join(root, '.artifact-cache'))).filter((name) => name.endsWith('.webp'));
  expect(prepared).toHaveLength(1);
  expect(prepared[0]).toEndWith('-lossless.webp');
});

test('slider percentages are exported only for equal resolutions and unequal aspects keep both images', async () => {
  const { id, root } = await savedReport(folder);
  const original = join(root, 'assets', (await client.getAsset(id, 'console-file')).hash);
  for (const [name, height] of [
    ['equal', 24],
    ['scaled', 12],
    ['square', 16],
  ] as const) {
    await client.add(id, 'compare', 'evidence', name, { layout: 'slider' });
    await client.add(id, 'image', name, name + '-before', { asset: 'console-file', alt: 'Before' });
    const path = join(folder, name + '.png');
    await Bun.file(original)
      .image()
      .resize(height === 24 ? 32 : 16, height, { fit: 'fill' })
      .png()
      .write(path);
    await client.ok([
      'add',
      id,
      'image',
      '--parent',
      name,
      '--id',
      name + '-after',
      '--source',
      path,
      '--alt',
      'After',
    ]);
  }
  const out = join(folder, 'compare.html');
  await client.ok(['export', id, '--format', 'html', '--out', out]);
  const html = await Bun.file(out).text();
  const sliders = html.match(/<artifact-compare .*?<\/artifact-compare>/gs)!;
  expect(sliders).toHaveLength(3);
  expect(sliders[0]).toContain('data-difference>Difference (0%)</label>');
  expect(sliders[1]).toContain('data-difference>Difference</label>');
  expect(sliders[1]).toContain('data-compare-slider');
  expect(sliders[2]).not.toContain('data-compare-slider');
  expect(sliders[2]).not.toContain('data-difference');
  expect(sliders[2]!.match(/<img /g)).toHaveLength(2);
  expect(html).not.toContain('getImageData(');
});
