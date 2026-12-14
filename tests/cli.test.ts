import { afterEach, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { artifactCli, directory, savedReport } from './helpers.ts';

let folder: string;
let client: ReturnType<typeof artifactCli>;
const artifactId = 'report';
let root: string;
beforeEach(async () => {
  folder = await directory();
  client = artifactCli(folder);
  root = join(folder, '.artifacts', artifactId);
  await client.ok(['create', artifactId, '--title', 'Report']);
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test('resolves an artifact ID from nested directories within its Git project', async () => {
  const project = join(folder, 'project');
  const nested = join(project, 'src', 'nested');
  await mkdir(nested, { recursive: true });
  await Bun.write(join(project, '.git'), 'gitdir: ../worktrees/project\n');
  const nestedClient = artifactCli(nested);
  const projectClient = artifactCli(project);
  const path = join(project, '.artifacts', artifactId);

  expect(await nestedClient.ok(['create', artifactId])).toMatchObject({ artifactId, path });
  expect(await projectClient.ok(['outline', artifactId])).toMatchObject({ title: artifactId });
  expect(await client.ok(['outline', artifactId])).toMatchObject({ title: 'Report' });
  expect(await projectClient.cli(['create', artifactId])).toMatchObject({
    status: 1,
    body: { error: { code: 'ARTIFACT_EXISTS', path } },
  });
  expect(await projectClient.cli(['create', '../outside'])).toMatchObject({
    status: 1,
    body: { error: { code: 'INVALID_ARGUMENT' } },
  });
});

test('uses the configured artifact storage across projects and processes', async () => {
  const project = join(folder, 'project');
  await mkdir(join(project, '.git'), { recursive: true });
  const projectClient = artifactCli(project, join(folder, '.config'));
  const artifactsDir = join(folder, 'shared');

  expect(await projectClient.ok(['config', 'set', 'artifacts-dir', '../shared'])).toMatchObject({
    artifactsDir,
  });
  expect(await client.cli(['outline', artifactId])).toMatchObject({
    status: 1,
    body: { error: { code: 'ARTIFACT_NOT_FOUND', path: join(artifactsDir, artifactId) } },
  });
  await projectClient.ok(['create', artifactId, '--title', 'Shared']);
  expect(await client.ok(['outline', artifactId])).toMatchObject({ title: 'Shared' });
});

test('exports HTML and Markdown inside the artifact by default and updates the same output', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  const htmlPath = join(root, 'exports', 'artifact.html');
  const markdownPath = join(root, 'exports', 'markdown');
  const entry = join(markdownPath, 'index.md');
  expect(await client.ok(['export', artifactId, '--format', 'html'])).toMatchObject({ path: htmlPath });
  await client.ok(['add', artifactId, 'text', '--parent', 'main', '--text', 'New content']);
  expect(await client.ok(['export', artifactId, '--format', 'html'])).toMatchObject({ path: htmlPath });
  expect(await Bun.file(htmlPath).text()).toContain('New content');
  expect(await client.ok(['export', artifactId, '--format', 'md'])).toMatchObject({
    path: markdownPath,
    entry,
  });
  expect(await Bun.file(entry).text()).toContain('New content');
  expect((await readdir(join(root, 'exports'))).sort()).toEqual(['artifact.html', 'markdown']);
});

test('a relative HTML --out overrides the default file in the artifact', async () => {
  const path = join(folder, 'custom.html');
  expect(await client.ok(['export', artifactId, '--format', 'html', '--out', 'custom.html'])).toMatchObject({
    path,
  });
  expect(await Bun.file(path).exists()).toBe(true);
  expect(await Bun.file(join(root, 'exports', 'artifact.html')).exists()).toBe(false);
});

test('create, schema, outline, get, update and apply share the root language tag', async () => {
  const id = 'guide';
  await client.ok(['create', id, '--lang', 'RU-ru']);
  expect(await client.ok(['schema', 'artifact'])).toMatchObject({
    properties: { properties: { lang: { type: 'string' } }, required: ['title'] },
  });
  expect(await client.ok(['outline', id])).toMatchObject({ lang: 'ru-RU' });
  const read = ['get', id, '--id', 'root', '--field', 'lang'];
  expect(await client.ok(read)).toMatchObject({ value: 'ru-RU', revision: 1 });
  const update = ['update', id, '--id', 'root', '--field', 'lang', '--if-revision'];
  await client.ok([...update, '1', '--value', 'zh-hant-tw']);
  expect(await client.ok(read)).toMatchObject({ value: 'zh-Hant-TW', revision: 2 });
  await client.ok(
    ['apply', id, '--input', '-'],
    JSON.stringify([{ op: 'update', id: 'root', field: 'lang', ifRevision: 2, value: 'pt-br' }]),
  );
  expect(await client.ok(read)).toMatchObject({ value: 'pt-BR', revision: 3 });
  await client.ok([...update, '3', '--unset']);
  expect((await client.ok(['get', id, '--id', 'root'])).data).toEqual({ title: id });
  const out = join(folder, 'guide.html');
  await client.ok(['export', id, '--format', 'html', '--out', out]);
  expect((await Bun.file(out).text()).startsWith('<!doctype html><html lang="en">')).toBe(true);
});

test('invalid language tags fail before creating or modifying an artifact', async () => {
  expect(await client.cli(['create', 'bad', '--lang', 'ru_RU'])).toMatchObject({
    status: 1,
    body: { error: { code: 'INVALID_DATA', issues: [{ path: ['lang'] }] } },
  });
  expect(await readdir(join(folder, '.artifacts'))).toEqual([artifactId]);
  const manifest = Bun.file(join(root, 'artifact.json'));
  const before = await manifest.text();
  for (const tag of ['', 'en" dir="rtl', 'en--GB']) {
    const result = await client.cli([
      'update',
      artifactId,
      '--id',
      'root',
      '--field',
      'lang',
      '--if-revision',
      '1',
      '--value',
      tag,
    ]);
    expect(result).toMatchObject({
      status: 1,
      body: { error: { code: 'INVALID_DATA', issues: [{ path: ['data', 'lang'] }] } },
    });
  }
  expect(await manifest.text()).toBe(before);
});

test('reads and edits a specific field with structured schema discovery and errors', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  const add = await client.ok([
    'add',
    artifactId,
    'text',
    '--parent',
    'main',
    '--id',
    'summary',
    '--text',
    'A **bold** summary.',
  ]);
  expect(add.node).toEqual({ id: 'summary', revision: 1 });
  const read = await client.ok(['get', artifactId, '--id', 'summary', '--field', 'text']);
  expect(read.value).toBe('A **bold** summary.');
  const schema = await client.ok(['schema', 'section']);
  expect(schema.children).toContain('row');
  const invalid = await client.cli([
    'update',
    artifactId,
    '--id',
    'summary',
    '--if-revision',
    '1',
    '--field',
    'text',
    '--value',
    '# Embedded heading',
  ]);
  expect(invalid.body.error?.code).toBe('BLOCK_IN_TEXT');
  expect((await client.ok(['get', artifactId, '--id', 'summary'])).revision).toBe(1);
  const updated = await client.ok([
    'update',
    artifactId,
    '--id',
    'summary',
    '--if-revision',
    '1',
    '--field',
    'text',
    '--value',
    'Next',
  ]);
  expect(updated.results).toEqual([{ id: 'summary', revision: 2 }]);
  const stale = await client.cli([
    'update',
    artifactId,
    '--id',
    'summary',
    '--if-revision',
    '1',
    '--field',
    'text',
    '--value',
    'Lost update',
  ]);
  expect(stale.status).toBe(3);
  expect(stale.body.error).toMatchObject({
    code: 'REVISION_CONFLICT',
    id: 'summary',
    expected: 1,
    actual: 2,
  });
});

test('get applies line ranges to text fields on assets and rejects non-text selections', async () => {
  const saved = await savedReport(folder);
  const manifest = Bun.file(join(saved.root, 'artifact.json'));
  saved.doc.assets['console-file']!.name = 'console\noutput.png';
  await Bun.write(manifest, JSON.stringify(saved.doc));
  const get = ['get', saved.id, '--id', 'console-file'];
  expect(await client.ok([...get, '--field', 'width'])).toEqual({ ok: true, id: 'console-file', value: 32 });
  expect(await client.ok([...get, '--field', 'name', '--lines', '2'])).toEqual({
    ok: true,
    id: 'console-file',
    value: 'output.png',
  });
  for (const options of [
    ['--field', 'width', '--lines', '2:5'],
    ['--field', 'name', '--lines', '3'],
    ['--lines', '1'],
  ]) {
    expect(await client.cli([...get, ...options])).toMatchObject({
      status: 1,
      body: { error: { code: 'INVALID_RANGE' } },
    });
  }
});

test('add preserves precedence between JSON properties, direct flags and input', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  await client.ok(
    [
      'add',
      artifactId,
      'code',
      '--parent',
      'main',
      '--id',
      'snippet',
      '--data',
      JSON.stringify({ title: 'JSON title', language: 'ts', source: 'JSON source', firstLine: 3 }),
      '--title',
      'Flag title',
      '--first-line',
      '7',
      '--input',
      '-',
    ],
    'Source from stdin\n',
  );
  expect((await client.ok(['get', artifactId, '--id', 'snippet'])).data).toEqual({
    title: 'Flag title',
    language: 'ts',
    source: 'Source from stdin\n',
    firstLine: 7,
  });
});

test('independent processes preserve disjoint edits and reject one competing edit', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  for (const id of ['one', 'two'])
    await client.ok(['add', artifactId, 'text', '--parent', 'main', '--id', id, '--text', id]);
  const update = (id: string, rev: string, text: string) =>
    client.cli(['update', artifactId, '--id', id, '--if-revision', rev, '--field', 'text', '--value', text]);
  const disjoint = await Promise.all([update('one', '1', 'A'), update('two', '1', 'B')]);
  expect(disjoint.map((item) => item.status)).toEqual([0, 0]);
  expect((await client.ok(['get', artifactId, '--id', 'one', '--field', 'text'])).value).toBe('A');
  expect((await client.ok(['get', artifactId, '--id', 'two', '--field', 'text'])).value).toBe('B');
  const competing = await Promise.all([update('one', '2', 'X'), update('one', '2', 'Y')]);
  expect(competing.map((item) => item.status).sort()).toEqual([0, 3]);
});

test('a rejected batch leaves the exact manifest untouched', async () => {
  const manifest = Bun.file(join(root, 'artifact.json'));
  const existing = await manifest.text();
  const batch = [
    { op: 'add', type: 'section', id: 'new-section', data: { title: 'New' } },
    { op: 'add', type: 'point', parent: 'new-section', data: {} },
  ];
  const result = await client.cli(['apply', artifactId, '--input', '-'], JSON.stringify(batch));
  expect(result.body.error?.operation).toBe(2);
  expect(await manifest.text()).toBe(existing);
});

test('reports malformed JSON and the index of a schema-invalid operation', async () => {
  const manifest = Bun.file(join(root, 'artifact.json'));
  const existing = await manifest.text();
  const args = ['apply', artifactId, '--input', '-'];
  expect(await client.cli(args, '[{')).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'INVALID_JSON' } },
  });
  const batch = [
    { op: 'add', type: 'text', id: 'valid', data: { text: 'Valid' } },
    { op: 'update', id: 'valid', ifRevision: '1', field: 'text', value: 'Next' },
  ];
  expect(await client.cli(args, JSON.stringify(batch))).toMatchObject({
    status: 1,
    body: {
      ok: false,
      error: { code: 'INVALID_DATA', operation: 2, issues: [{ path: ['ifRevision'] }] },
    },
  });
  expect(await manifest.text()).toBe(existing);
});

test.each([
  ['pie', { x: 'negative', y: -1 }],
  ['scatter', { x: 'label', y: 1 }],
])('rejects invalid %s chart data without adding the node', async (kind, point) => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  const batch = [
    {
      op: 'add',
      parent: 'main',
      type: 'chart',
      id: 'chart',
      data: { kind, title: 'Chart', description: 'Data', series: [{ name: 'Values', points: [point] }] },
    },
  ];
  expect(await client.cli(['apply', artifactId, '--input', '-'], JSON.stringify(batch))).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'INVALID_CHART', id: 'chart', field: 'series', operation: 1 } },
  });
  expect((await client.ok(['outline', artifactId, '--id', 'main'])).childCount).toBe(0);
});

test('array updates reject properties and gaps without changing the saved revision', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  const series = [{ name: 'Values', points: [{ x: 0, y: 1 }] }];
  const data = { kind: 'line', title: 'Chart', description: 'Data', series };
  await client.ok([
    'add',
    artifactId,
    'chart',
    '--parent',
    'main',
    '--id',
    'chart',
    '--data',
    JSON.stringify(data),
  ]);
  const manifest = Bun.file(join(root, 'artifact.json'));
  const before = await manifest.text();
  const update = (revision: string, field: string) => [
    'update',
    artifactId,
    '--id',
    'chart',
    '--if-revision',
    revision,
    '--field',
    field,
  ];
  for (const key of ['name', 'length', '-1', '01', '2', '4294967295']) {
    const field = `series.0.points.${key}`;
    expect(await client.cli([...update('1', field), '--value-json', '0'])).toMatchObject({
      status: 1,
      body: { error: { code: 'UNKNOWN_FIELD', field } },
    });
  }
  expect((await client.cli([...update('1', 'series.0'), '--unset'])).body.error?.code).toBe(
    'INVALID_ARGUMENT',
  );
  expect(await manifest.text()).toBe(before);

  await client.ok([...update('1', 'series.0.points.0.y'), '--value-json', '2']);
  await client.ok([...update('2', 'series.0.points.1'), '--value-json', '{"x":1,"y":3}']);
  expect(await client.ok(['get', artifactId, '--id', 'chart', '--field', 'series.0.points'])).toMatchObject({
    revision: 3,
    value: [
      { x: 0, y: 2 },
      { x: 1, y: 3 },
    ],
  });
});

test('tree rejects cycles and moves retain the addressed child', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'parent', '--title', 'Parent']);
  await client.ok(['add', artifactId, 'section', '--parent', 'parent', '--id', 'child', '--title', 'Child']);
  const cycle = await client.cli([
    'move',
    artifactId,
    '--id',
    'parent',
    '--if-revision',
    '2',
    '--parent',
    'child',
  ]);
  expect(cycle.body.error?.code).toBe('INVALID_TREE');
  await client.ok([
    'move',
    artifactId,
    '--id',
    'child',
    '--if-revision',
    '1',
    '--before',
    'parent',
    '--parent',
    'root',
  ]);
  const outline = await client.ok(['outline', artifactId, '--depth', '1']);
  expect(outline.children).toMatchObject([{ id: 'child' }, { id: 'parent' }]);
});

test('removing a section removes its descendants and preserves sibling order and revisions', async () => {
  await client.ok(
    ['apply', artifactId, '--input', '-'],
    JSON.stringify([
      { op: 'add', type: 'section', id: 'before', data: { title: 'Before' } },
      { op: 'add', type: 'section', id: 'section', data: { title: 'Section' } },
      { op: 'add', type: 'section', id: 'nested', parent: 'section', data: { title: 'Nested' } },
      { op: 'add', type: 'text', id: 'leaf', parent: 'nested', data: { text: 'Leaf' } },
      { op: 'add', type: 'section', id: 'after', data: { title: 'After' } },
    ]),
  );
  const parent = await client.ok(['get', artifactId, '--id', 'root']);
  const section = await client.ok(['get', artifactId, '--id', 'section']);
  const removed = await client.ok([
    'remove',
    artifactId,
    '--id',
    'section',
    '--if-revision',
    String(section.revision),
  ]);
  expect(removed.results).toEqual([{ id: 'section', removed: true }]);

  const outline = await client.ok(['outline', artifactId, '--depth', '1']);
  expect(outline.revision).toBe(parent.revision! + 1);
  expect(outline.children).toEqual([
    { id: 'before', revision: 1, type: 'section', title: 'Before', childCount: 0 },
    { id: 'after', revision: 1, type: 'section', title: 'After', childCount: 0 },
  ]);
  for (const id of ['section', 'nested', 'leaf']) {
    expect(await client.cli(['get', artifactId, '--id', id])).toMatchObject({
      status: 1,
      body: { ok: false, error: { code: 'NODE_NOT_FOUND', id } },
    });
  }
});

test('a reused ID rejects edits from every previous incarnation, even without the cache', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  const add = ['add', artifactId, 'text', '--parent', 'main', '--id', 'note', '--text'];
  const edit = [
    'update',
    artifactId,
    '--id',
    'note',
    '--field',
    'text',
    '--value',
    'Edited',
    '--if-revision',
  ];
  const remove = ['remove', artifactId, '--id', 'note', '--if-revision'];
  await client.ok([...add, 'First']);
  await client.ok([...edit, '1']);
  await client.ok([...remove, '2']);
  await rm(join(root, '.artifact-cache'), { recursive: true });
  expect((await client.ok([...add, 'Second'])).node).toMatchObject({ revision: 3 });
  for (const revision of ['1', '2']) {
    expect(await client.cli([...edit, revision])).toMatchObject({
      status: 3,
      body: { error: { code: 'REVISION_CONFLICT', actual: 3 } },
    });
  }
  expect((await client.ok(['get', artifactId, '--id', 'note'])).data).toMatchObject({ text: 'Second' });
  await client.ok([...remove, '3']);
  expect((await client.ok([...add, 'Third'])).node).toMatchObject({ revision: 4 });
  expect((await client.cli([...remove, '3'])).status).toBe(3);
  await client.ok([...edit, '4']);
});

test('a batch can move a node repeatedly across parents that it also edits', async () => {
  const result = await client.ok(
    ['apply', artifactId, '--input', '-'],
    JSON.stringify([
      { op: 'add', type: 'section', id: 'first', data: { title: 'First' } },
      { op: 'add', type: 'section', id: 'second', data: { title: 'Second' } },
      { op: 'add', type: 'text', id: 'entry', parent: 'first', data: { text: 'Entry' } },
      { op: 'update', id: 'first', ifRevision: 2, field: 'title', value: 'Edited first' },
      { op: 'move', id: 'entry', ifRevision: 1, parent: 'second' },
      { op: 'update', id: 'second', ifRevision: 2, field: 'title', value: 'Edited second' },
      { op: 'move', id: 'entry', ifRevision: 2, parent: 'first' },
      { op: 'remove', id: 'first', ifRevision: 5 },
      { op: 'add', type: 'text', id: 'entry', parent: 'second', data: { text: 'Replacement' } },
    ]),
  );
  expect(result.revision).toBe(2);
  expect(await client.ok(['outline', artifactId, '--depth', '2'])).toMatchObject({
    revision: 4,
    children: [
      {
        id: 'second',
        revision: 5,
        title: 'Edited second',
        children: [{ id: 'entry', revision: 4, preview: 'Replacement' }],
      },
    ],
  });
});

test('preserves newlines and allows range edits to source', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  await client.ok(
    ['add', artifactId, 'code', '--parent', 'main', '--id', 'code', '--input', '-'],
    'one\ntwo\nthree\n',
  );
  await client.ok(
    [
      'update',
      artifactId,
      '--id',
      'code',
      '--if-revision',
      '1',
      '--field',
      'source',
      '--lines',
      '2:2',
      '--input',
      '-',
    ],
    'replacement',
  );
  expect((await client.ok(['get', artifactId, '--id', 'code', '--field', 'source'])).value).toBe(
    'one\nreplacement\nthree\n',
  );
  expect((await client.ok(['get', artifactId, '--id', 'code', '--lines', '2:3'])).value).toBe(
    'replacement\nthree',
  );
});

test('line ranges preserve CRLF boundaries, mixed line endings and the final empty line', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  const source = 'one\r\ntwo\r\nthree\nfour\r\n';
  await client.ok(['add', artifactId, 'code', '--parent', 'main', '--id', 'code', '--input', '-'], source);
  const get = ['get', artifactId, '--id', 'code'];
  const lines = async (range: string) => (await client.ok([...get, '--lines', range])).value;
  expect(await lines('2')).toBe('two');
  expect(await lines('1:4')).toBe('one\r\ntwo\r\nthree\nfour');
  expect(await lines('5')).toBe('');
  for (const range of ['0', '3:2', '1:6']) {
    expect(await client.cli([...get, '--lines', range])).toMatchObject({
      status: 1,
      body: { error: { code: 'INVALID_RANGE', lines: 5 } },
    });
  }
  const update = ['update', artifactId, '--id', 'code', '--field', 'source', '--if-revision'];
  await client.ok([...update, '1', '--lines', '2', '--value', 'next']);
  expect((await client.ok(get)).data).toMatchObject({ source: 'one\r\nnext\r\nthree\nfour\r\n' });
  await client.ok([...update, '2', '--lines', '3:4', '--value', 'last']);
  expect((await client.ok(get)).data).toMatchObject({ source: 'one\r\nnext\r\nlast\r\n' });
  await client.ok([...update, '3', '--lines', '4', '--value', 'end']);
  expect(await lines('1:4')).toBe('one\r\nnext\r\nlast\r\nend');
});

test('a list item can be edited independently and keeps its place', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 'main', '--title', 'Main']);
  await client.ok(['add', artifactId, 'list', '--parent', 'main', '--id', 'tasks', '--ordered']);
  await client.ok(['add', artifactId, 'item', '--id', 'one', '--parent', 'tasks', '--text', 'First']);
  await client.ok(['add', artifactId, 'item', '--id', 'two', '--parent', 'tasks', '--text', 'Second']);
  await client.ok([
    'update',
    artifactId,
    '--id',
    'two',
    '--if-revision',
    '1',
    '--field',
    'text',
    '--value',
    '**Revised**',
  ]);
  const list = await client.ok(['get', artifactId, '--id', 'tasks']);
  expect(list.children).toEqual(['one', 'two']);
  const exported = await client.markdown(artifactId, '--out', join(folder, 'list'));
  expect(await Bun.file(exported.entry).text()).toContain('2. <a id="node:two"></a>**Revised**');

  await client.ok([
    'update',
    artifactId,
    '--id',
    'tasks',
    '--if-revision',
    String(list.revision),
    '--field',
    'title',
    '--value',
    'Tasks',
  ]);
  const htmlPath = join(folder, 'list.html');
  await client.ok(['export', artifactId, '--format', 'html', '--out', htmlPath]);
  const html = await Bun.file(htmlPath).text();
  expect(html).toContain(
    '<div id="node:tasks" class="block"><h3>Tasks</h3><ol class="report-list" role="list">',
  );
  expect(html).toContain(
    '<li id="node:two" class="report-list-row"><span class="report-list-label">2</span> ' +
      '<div class="report-list-content"><strong>Revised</strong></div></li>',
  );
});

test('only sections belong to the artifact', async () => {
  expect(await client.ok(['schema', 'artifact'])).toMatchObject({ children: ['section'] });
  expect((await client.cli(['add', artifactId, 'text', '--text', 'orphan'])).body.error?.code).toBe(
    'INVALID_PARENT',
  );
  expect(await client.ok(['outline', artifactId])).toMatchObject({ type: 'artifact', childCount: 0 });
});

test('read-only checklist items can be authored with flags and stdin', async () => {
  await client.ok(['add', artifactId, 'section', '--id', 's', '--title', 'Tasks']);
  await client.ok(['add', artifactId, 'checklist', '--id', 'list', '--parent', 's']);
  await client.ok(
    ['add', artifactId, 'check', '--id', 'check', '--parent', 'list', '--done', '--input', '-'],
    'Complete',
  );
  expect(await client.ok(['outline', artifactId, '--id', 'check'])).toMatchObject({ preview: 'Complete' });
  expect((await client.ok(['get', artifactId, '--id', 'check', '--field', 'done'])).value).toBe(true);
});
