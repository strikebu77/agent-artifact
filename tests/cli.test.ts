import { afterEach, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { cli, directory, ok } from './helpers.ts';

let folder: string;
let root: string;
beforeEach(async () => {
  folder = await directory();
  root = join(folder, 'report');
  await ok(['create', root, '--title', 'Report']);
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test('reads and edits a specific field with structured schema discovery and errors', async () => {
  const add = await ok(['add', root, 'text', '--id', 'summary', '--text', 'A **bold** summary.']);
  expect(add.node).toEqual({ id: 'summary', revision: 1 });
  const read = await ok(['get', root, '--id', 'summary', '--field', 'text']);
  expect(read.value).toBe('A **bold** summary.');
  const schema = await ok(['schema', 'section']);
  expect(schema.children).toContain('row');
  const invalid = await cli([
    'update',
    root,
    '--id',
    'summary',
    '--if-revision',
    '1',
    '--field',
    'text',
    '--value',
    '# Embedded heading',
  ]);
  expect(invalid.body.error.code).toBe('BLOCK_IN_TEXT');
  expect((await ok(['get', root, '--id', 'summary'])).revision).toBe(1);
  const updated = await ok([
    'update',
    root,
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
  const stale = await cli([
    'update',
    root,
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

test('add preserves precedence between JSON properties, direct flags and input', async () => {
  await ok(
    [
      'add',
      root,
      'code',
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
  expect((await ok(['get', root, '--id', 'snippet'])).data).toEqual({
    title: 'Flag title',
    language: 'ts',
    source: 'Source from stdin\n',
    firstLine: 7,
  });
});

test('independent processes preserve disjoint edits and reject one competing edit', async () => {
  for (const id of ['one', 'two']) await ok(['add', root, 'text', '--id', id, '--text', id]);
  const update = (id: string, rev: string, text: string) =>
    cli(['update', root, '--id', id, '--if-revision', rev, '--field', 'text', '--value', text]);
  const disjoint = await Promise.all([update('one', '1', 'A'), update('two', '1', 'B')]);
  expect(disjoint.map((item) => item.status)).toEqual([0, 0]);
  expect((await ok(['get', root, '--id', 'one', '--field', 'text'])).value).toBe('A');
  expect((await ok(['get', root, '--id', 'two', '--field', 'text'])).value).toBe('B');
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
  const result = await cli(['apply', root, '--input', '-'], JSON.stringify(batch));
  expect(result.body.error.operation).toBe(2);
  expect(await manifest.text()).toBe(existing);
});

test('reports malformed JSON and the index of a schema-invalid operation', async () => {
  const manifest = Bun.file(join(root, 'artifact.json'));
  const existing = await manifest.text();
  const args = ['apply', root, '--input', '-'];
  expect(await cli(args, '[{')).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'INVALID_JSON' } },
  });
  const batch = [
    { op: 'add', type: 'text', id: 'valid', data: { text: 'Valid' } },
    { op: 'update', id: 'valid', ifRevision: '1', field: 'text', value: 'Next' },
  ];
  expect(await cli(args, JSON.stringify(batch))).toMatchObject({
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
  const batch = [
    {
      op: 'add',
      type: 'chart',
      id: 'chart',
      data: { kind, title: 'Chart', description: 'Data', series: [{ name: 'Values', points: [point] }] },
    },
  ];
  expect(await cli(['apply', root, '--input', '-'], JSON.stringify(batch))).toMatchObject({
    status: 1,
    body: { ok: false, error: { code: 'INVALID_CHART', id: 'chart', field: 'series', operation: 1 } },
  });
  expect((await ok(['outline', root])).childCount).toBe(0);
});

test('tree rejects cycles and moves retain the addressed child', async () => {
  await ok(['add', root, 'section', '--id', 'parent', '--title', 'Parent']);
  await ok(['add', root, 'section', '--parent', 'parent', '--id', 'child', '--title', 'Child']);
  const cycle = await cli(['move', root, '--id', 'parent', '--if-revision', '2', '--parent', 'child']);
  expect(cycle.body.error.code).toBe('INVALID_TREE');
  await ok(['move', root, '--id', 'child', '--if-revision', '1', '--before', 'parent', '--parent', 'root']);
  const outline = await ok(['outline', root, '--depth', '1']);
  expect(outline.children.map((node: { id: string }) => node.id)).toEqual(['child', 'parent']);
});

test('removing a section removes its descendants and preserves sibling order and revisions', async () => {
  await ok(
    ['apply', root, '--input', '-'],
    JSON.stringify([
      { op: 'add', type: 'text', id: 'before', data: { text: 'Before' } },
      { op: 'add', type: 'section', id: 'section', data: { title: 'Section' } },
      { op: 'add', type: 'section', id: 'nested', parent: 'section', data: { title: 'Nested' } },
      { op: 'add', type: 'text', id: 'leaf', parent: 'nested', data: { text: 'Leaf' } },
      { op: 'add', type: 'text', id: 'after', data: { text: 'After' } },
    ]),
  );
  const parent = await ok(['get', root, '--id', 'root']);
  const section = await ok(['get', root, '--id', 'section']);
  const removed = await ok(['remove', root, '--id', 'section', '--if-revision', String(section.revision)]);
  expect(removed.results).toEqual([{ id: 'section', removed: true }]);

  const outline = await ok(['outline', root, '--depth', '1']);
  expect(outline.revision).toBe(parent.revision + 1);
  expect(outline.children).toEqual([
    { id: 'before', revision: 1, type: 'text', preview: 'Before', childCount: 0 },
    { id: 'after', revision: 1, type: 'text', preview: 'After', childCount: 0 },
  ]);
  for (const id of ['section', 'nested', 'leaf']) {
    expect(await cli(['get', root, '--id', id])).toMatchObject({
      status: 1,
      body: { ok: false, error: { code: 'NODE_NOT_FOUND', id } },
    });
  }
});

test('a batch can move a node repeatedly across parents that it also edits', async () => {
  const result = await ok(
    ['apply', root, '--input', '-'],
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
  expect(await ok(['outline', root, '--depth', '2'])).toMatchObject({
    revision: 4,
    children: [
      {
        id: 'second',
        revision: 5,
        title: 'Edited second',
        children: [{ id: 'entry', revision: 1, preview: 'Replacement' }],
      },
    ],
  });
});

test('preserves newlines and allows range edits to source', async () => {
  await ok(['add', root, 'code', '--id', 'code', '--input', '-'], 'one\ntwo\nthree\n');
  await ok(
    [
      'update',
      root,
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
  expect((await ok(['get', root, '--id', 'code', '--field', 'source'])).value).toBe(
    'one\nreplacement\nthree\n',
  );
  expect((await ok(['get', root, '--id', 'code', '--lines', '2:3'])).value).toBe('replacement\nthree');
});

test('a list item can be edited independently and keeps its place', async () => {
  await ok(['add', root, 'list', '--id', 'tasks', '--ordered']);
  await ok(['add', root, 'item', '--id', 'one', '--parent', 'tasks', '--text', 'First']);
  await ok(['add', root, 'item', '--id', 'two', '--parent', 'tasks', '--text', 'Second']);
  await ok([
    'update',
    root,
    '--id',
    'two',
    '--if-revision',
    '1',
    '--field',
    'text',
    '--value',
    '**Revised**',
  ]);
  const list = await ok(['get', root, '--id', 'tasks']);
  expect(list.children).toEqual(['one', 'two']);
  const exported = await ok(['export', root, '--format', 'md', '--out', join(folder, 'list')]);
  expect(await Bun.file(exported.entry).text()).toContain('2. <a id="node:two"></a>**Revised**');

  await ok([
    'update',
    root,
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
  await ok(['export', root, '--format', 'html', '--out', htmlPath]);
  const html = await Bun.file(htmlPath).text();
  expect(html).toContain(
    '<div id="node:tasks" class="block"><h2>Tasks</h2><ol class="report-list" role="list">',
  );
  expect(html).toContain(
    '<li id="node:two" class="report-list-row"><span class="report-list-label">2</span> ' +
      '<div class="report-list-content"><strong>Revised</strong></div></li>',
  );
});
