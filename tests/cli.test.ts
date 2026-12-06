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

test('tree rejects cycles and moves retain the addressed child', async () => {
  await ok(['add', root, 'section', '--id', 'parent', '--title', 'Parent']);
  await ok(['add', root, 'section', '--parent', 'parent', '--id', 'child', '--title', 'Child']);
  const cycle = await cli(['move', root, '--id', 'parent', '--if-revision', '2', '--parent', 'child']);
  expect(cycle.body.error.code).toBe('INVALID_TREE');
  await ok(['move', root, '--id', 'child', '--if-revision', '1', '--before', 'parent', '--parent', 'root']);
  const outline = await ok(['outline', root, '--depth', '1']);
  expect(outline.children.map((node: { id: string }) => node.id)).toEqual(['child', 'parent']);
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
  expect((await ok(['get', root, '--id', 'tasks'])).children).toEqual(['one', 'two']);
  const exported = await ok(['export', root, '--format', 'md', '--out', join(folder, 'list')]);
  expect(await Bun.file(exported.entry).text()).toContain('2. <a id="node:two"></a>**Revised**');
});
