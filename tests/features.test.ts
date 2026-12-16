import { mutate, newDocument, type NodeEdit } from '../src/document.ts';
import type { NodeType } from '../src/schema.ts';
import { renderContext } from '../src/render/context.ts';
import { renderHtml } from '../src/render/html/page.ts';
import { markdown } from '../src/render/markdown.ts';
import { numberFormats } from '../src/render/values.ts';
import { expect, test } from 'bun:test';
import { childrenOf, documentSchema, fields } from '../src/schema.ts';

const { formatValue, metricValues } = numberFormats('en');

async function render(
  type: NodeType,
  data: Record<string, unknown>,
  children: Extract<NodeEdit, { op: 'add' }>[] = [],
) {
  const doc = newDocument('Report');
  mutate(doc, {
    op: 'update',
    id: 'root',
    ifRevision: 1,
    field: 'sources',
    value: [{ id: 'src', title: 'Book', url: 'https://example.org/' }],
  });
  mutate(doc, { op: 'add', type: 'section', id: 's', data: { title: 'Section' } });
  mutate(doc, { op: 'add', type, id: 'b', parent: 's', data });
  for (const child of children) mutate(doc, child);
  const context = renderContext('.', doc, 'html');
  const html = (await Array.fromAsync(renderHtml(context))).join('');
  const assets = { media: () => Promise.resolve('image.webp'), chart: () => Promise.resolve('plot.svg') };
  const md = (await Array.fromAsync(markdown({ ...context, assets }, doc.nodes.root!, 1))).join('');
  return { html, md };
}

test('row layout belongs to the renderer', () => {
  expect(fields.row.safeParse({ columns: 2 }).success).toBe(false);
  expect(childrenOf.row).toContain('list');
  for (const type of ['row', 'section', 'compare'] as const) expect(childrenOf.row).not.toContain(type);
});
test('units and precision preserve zero and missing values', () => {
  expect(formatValue(0, 'ms', 1)).toBe('0.0 ms');
  expect(formatValue(null, 'ms')).toBe('—');
});

test('metric in HTML and Markdown', async () => {
  const { html, md } = await render('metric', { title: 'Time', value: 8, unit: 'ms', baseline: 12 });
  expect(html).toContain('8 ms');
  expect(md).toContain('8 ms');
});

test('callout in HTML and Markdown', async () => {
  const { html, md } = await render('callout', { kind: 'warning', text: '**Caution**' });
  expect(html).toContain('Caution');
  expect(md).toContain('Caution');
});

test('properties in HTML and Markdown', async () => {
  const { html, md } = await render('properties', { entries: [{ label: 'OS', value: 'macOS' }] });
  expect(html).toContain('macOS');
  expect(md).toContain('macOS');
});

test('table in HTML and Markdown', async () => {
  const { html, md } = await render('table', {
    columns: [{ label: 'Cost', kind: 'number', unit: 'USD' }],
    rows: [[10], [null]],
  });
  expect(html).toContain('10 USD');
  expect(md).toContain('10 USD');
});
test('tables reject incorrect cells', async () => {
  await expect(render('table', { columns: [{ label: 'Value' }], rows: [[1]] })).rejects.toMatchObject({
    code: 'INVALID_TABLE',
  });
});

test('chart in HTML and Markdown', async () => {
  const { html, md } = await render('chart', {
    kind: 'line',
    title: 'Cost',
    description: 'Time',
    series: [{ name: 'T', points: [{ x: 1, y: 5 }] }],
    thresholds: [{ label: 'Limit', value: 10 }],
  });
  expect(html).toContain('Limit');
  expect(md).toContain('Limit');
});
test('area fills break across gaps', async () => {
  const { html } = await render('chart', {
    kind: 'area',
    title: 'Cost',
    description: 'Time',
    series: [
      {
        name: 'T',
        points: [
          { x: 1, y: 5 },
          { x: 2, y: null },
          { x: 3, y: 7 },
        ],
      },
    ],
  });
  expect(html.includes('Z M ')).toBe(true);
});
test('donut shares pie constraints', async () => {
  const data = {
    kind: 'donut',
    title: 'Size',
    description: 'Parts',
    series: [{ name: 'S', points: [{ x: 'One', y: 5 }] }],
  };
  expect((await render('chart', data)).html.includes('r="70"')).toBe(true);
  await expect(
    render('chart', { ...data, thresholds: [{ label: 'Limit', value: 1 }] }),
  ).rejects.toMatchObject({ code: 'INVALID_CHART' });
});
test('details expose content to both exports', async () => {
  const { html, md } = await render('details', { title: 'Log' }, [
    { op: 'add', type: 'text', parent: 'b', data: { text: 'Nested' } },
  ]);
  expect(html).toContain('<summary>Log</summary>');
  expect(md).toContain('Nested');
});
test('tabs retain every panel in Markdown', async () => {
  const { md } = await render(
    'tabs',
    {},
    ['One', 'Two'].map((title) => ({ op: 'add', type: 'tab', parent: 'b', data: { title } })),
  );
  expect(md).toContain('One');
  expect(md).toContain('Two');
});
test('check status belongs to the report', async () => {
  const { md, html } = await render('checklist', {}, [
    { op: 'add', type: 'check', parent: 'b', data: { text: 'Tested', done: true } },
  ]);
  expect(md).toContain('- [x]');
  expect(html).toContain('1 / 1');
});
test('step attachments survive both exports', async () => {
  const { md, html } = await render('steps', {}, [
    { op: 'add', type: 'step', id: 'a', parent: 'b', data: { title: 'Run' } },
    { op: 'add', type: 'code', parent: 'a', data: { source: 'example()' } },
  ]);
  expect(md).toContain('example()');
  expect(html).toContain('class="steps"');
});
test('timeline uses the supplied event order', async () => {
  const { md, html } = await render('timeline', {}, [
    { op: 'add', type: 'event', parent: 'b', data: { title: 'Started', time: '09:15' } },
  ]);
  expect(md).toContain('09:15');
  expect(html).toContain('Started');
});
test('numbered citations return to the referenced block', async () => {
  const { html, md } = await render('text', { text: 'Result', citations: ['src'] });
  for (const result of [html, md]) {
    expect(result).toContain('#source:src');
    expect(result).toContain('#node:b');
  }
  await expect(render('text', { text: 'X', citations: ['missing'] })).rejects.toMatchObject({
    code: 'INVALID_REFERENCE',
  });
});

test('quote in HTML and Markdown', async () => {
  const { html, md } = await render('quote', { text: 'Testing', author: 'Eve', citations: ['src'] });
  expect(html).toContain('Eve');
  expect(md).toContain('Eve');
});
test('code preserves escaped content and multiline comment anchors', async () => {
  const { html, md } = await render('code', { language: 'ts', source: '/* <script>\n*/ const x = 1;' });
  expect(html).toContain('class="syntax-keyword">const');
  expect(html).toContain('id="code:b:2"');
  expect(md).toContain('*/ const x = 1;');
});
test('highlight ranges use original line numbers', async () => {
  const data = { source: 'a\nb', firstLine: 5, highlights: [{ line: 5, endLine: 6 }] };
  const { html, md } = await render('code', data);
  expect(html.match(/class="source-line" data-highlight/g)).toHaveLength(2);
  expect(md).toContain('5–6');
  await expect(render('code', { ...data, firstLine: 10 })).rejects.toMatchObject({
    code: 'INVALID_REFERENCE',
  });
});
test('comments are separate from source', async () => {
  const { html, md } = await render('code', { source: 'example', comments: [{ line: 1, text: '<unsafe>' }] });
  expect(html).toContain('&lt;unsafe&gt;');
  expect(md).toContain('```\nexample\n```');
});
test('findings keep author-assigned status', async () => {
  const { html, md } = await render('findings', {}, [
    {
      op: 'add',
      type: 'finding',
      parent: 'b',
      data: { title: 'Check', description: 'Recheck', status: 'fixed' },
    },
  ]);
  expect(html).toContain('data-status="fixed"');
  expect(md).toContain('fixed');
  expect(md).not.toContain('1 fixed');
  expect(html).not.toContain('class="media-caption finding-summary"');
  expect(html).not.toContain('filterSeverity');
});

test('summaries and filter controls start at three findings per group', async () => {
  const issues = ['fixed', 'accepted', 'open'].map((status) => ({
    op: 'add' as const,
    type: 'finding' as const,
    parent: 'b',
    data: { title: status, description: 'Follow up', status },
  }));
  for (const size of [2, 3]) {
    const { html, md } = await render('findings', {}, issues.slice(0, size));
    expect(html.includes('class="media-caption finding-summary"')).toBe(size === 3);
    expect(html.includes('filterSeverity')).toBe(size === 3);
    expect(md.includes('1 fixed')).toBe(size === 3);
    expect(html).toContain('data-status="accepted"');
  }
});

test('table search starts at ten rows and sorting stays available for smaller tables', async () => {
  for (const size of [9, 10]) {
    const { html } = await render('table', {
      columns: [{ label: 'Value', kind: 'number' }],
      rows: Array.from({ length: size }, (_, i) => [i]),
    });
    expect(html.includes('type="search" placeholder="Filter rows" aria-label="Filter rows"')).toBe(
      size === 10,
    );
    expect(html.includes('search.oninput')).toBe(size === 10);
    expect(html).toContain('aria-sort');
  }
});
test('short consecutive run numbers never show fractional ticks', async () => {
  const points = Array.from({ length: 6 }, (_, i) => ({ x: i + 1, y: 0 }));
  const { html } = await render('chart', {
    title: 'Runs',
    description: 'Measurements',
    kind: 'line',
    series: [{ name: 'Times', points }],
  });
  expect(html.includes('>2.25</text>')).toBe(false);
  expect(html.includes('>5</text>')).toBe(true);
});

test('moving an explicit row preserves its child references and revisions', () => {
  const doc = newDocument('Title', 'Description');
  expect(doc.nodes.root).toMatchObject({ type: 'artifact', data: { description: 'Description' } });
  expect(new Set(childrenOf.row)).toEqual(
    new Set([
      'text',
      'list',
      'image',
      'video',
      'chart',
      'metric',
      'callout',
      'properties',
      'quote',
      'checklist',
    ]),
  );
  for (const id of ['left', 'right']) mutate(doc, { op: 'add', type: 'section', id, data: { title: id } });
  mutate(doc, { op: 'add', type: 'row', id: 'r', parent: 'left', data: {} });
  mutate(doc, { op: 'add', type: 'text', id: 't', parent: 'r', data: { text: 'Content' } });
  mutate(doc, { op: 'move', id: 'r', parent: 'right', ifRevision: 2 });
  expect(doc.nodes.right!.children).toEqual(['r']);
  expect(doc.nodes.r).toMatchObject({ children: ['t'], revision: 3 });
  expect(doc.nodes.t!.revision).toBe(1);
  expect(() => mutate(doc, { op: 'move', id: 'r', parent: 'left', ifRevision: 2 })).toThrow();
  expect(documentSchema.safeParse({ ...doc, schemaVersion: 1 }).success).toBe(false);
});
test('chart precision applies to titles and data', async () => {
  const { html, md } = await render('chart', {
    kind: 'line',
    title: 'Cost',
    description: 'Time',
    series: [{ name: 'T', points: [{ x: 1, y: 5 }] }],
    unit: 'ms',
    decimals: 1,
  });
  expect(html).toContain('T: 1, 5.0 ms');
  expect(md).toContain('5.0 ms');
});
test('metric deltas do not expose floating point noise', () => {
  expect(metricValues({ value: 0.3, baseline: 0.1 }).comparison).toBe('0.1 → 0.3 (+0.2)');
});
test('links back to findings survive list serialization', async () => {
  const { md } = await render('details', { title: 'Tasks' }, [
    { op: 'add', type: 'list', parent: 'b', id: 'tasks', data: {} },
    { op: 'add', type: 'item', parent: 'tasks', id: 'todo', data: { text: 'Fix' } },
    { op: 'add', type: 'findings', parent: 'b', id: 'issues', data: {} },
    {
      op: 'add',
      type: 'finding',
      parent: 'issues',
      id: 'retry',
      data: { title: 'Retry', description: 'Recheck', references: [{ target: 'todo' }] },
    },
  ]);
  expect(md).toContain('Fix [↩ retry](#node:retry)');
});

test('text exports have navigation without unrelated styles, controls or client code', async () => {
  const { html } = await render('text', { text: 'Short report' });
  expect(html).toContain('reading-progress');
  expect(Buffer.byteLength(html)).toBeLessThan(20 * 1024);
  for (const extra of [
    '@font-face',
    'data:font/',
    '.image-viewer',
    '.compare-viewport',
    '.code-toolbar',
    '.chart-plot',
    '[data-table]',
    '[data-diagram]',
    'class ArtifactVideo',
    'filterSeverity',
    'copyUnavailable',
    'imageViewport',
    'data-gallery',
  ]) {
    expect(html).not.toContain(extra);
  }
});

test('component resources include shared dependencies once and omit unrelated clients', async () => {
  const { html } = await render('details', { title: 'Details' }, [
    { op: 'add', type: 'code', parent: 'b', data: { source: 'first' } },
    { op: 'add', type: 'code', parent: 'b', data: { source: 'second' } },
    {
      op: 'add',
      type: 'chart',
      parent: 'b',
      data: {
        title: 'Budget',
        description: 'Time',
        kind: 'bar',
        series: [{ name: 'Report', points: [{ x: 1, y: 5 }] }],
      },
    },
  ]);
  expect(html.match(/class ArtifactCode extends/g)).toHaveLength(1);
  expect(html.match(/\.code-toolbar \{/g)).toHaveLength(1);
  expect(html).toContain('border-collapse: collapse');
  expect(html).toContain('tip.hidden = true');
  expect(html).not.toContain('ui.filterRows');
  expect(html).not.toContain('imageViewport');
});

test('unified patches keep only annotated line anchors on the correct file and side', async () => {
  const part = (path: string) =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,3 +1,3 @@\n first\n-const old = 1;\n+const next = 2;\n <last>\n`;
  const patch = part('a.ts') + part('b.ts');
  const { html, md } = await render('diff', {
    patch,
    comments: [{ path: 'b.ts', side: 'before', line: 2, text: 'Change this' }],
    highlights: [{ path: 'a.ts', side: 'after', line: 2, endLine: 3 }],
  });
  const targets = [...html.matchAll(/id="(diff:[^"]+)"/g)].map((match) => match[1]);
  expect(targets).toEqual(['diff:b:after:YS50cw:2', 'diff:b:after:YS50cw:3', 'diff:b:before:Yi50cw:2']);
  expect(html).not.toContain('syntax-keyword');
  expect(html).not.toContain('split-patch');
  expect(html).toContain('&lt;last&gt;');
  expect(html).toContain('<ins data-highlight>');
  expect(html).toContain('Change this');
  expect(html).toContain('data-lines="1  1"');
  expect(md).toContain(patch);
});

test('long patches keep unmarked rows compact and retain all changed lines', async () => {
  const count = 500;
  const lines = (sign: string) =>
    Array.from({ length: count }, (_, index) => sign + 'renderLine(' + index + ');\n').join('');
  const patch = `--- a/report.js\n+++ b/report.js\n@@ -1,${count} +1,${count} @@\n${lines('-')}${lines('+')}`;
  const { html } = await render('diff', {
    patch,
    comments: [{ line: 320, side: 'after', text: 'Check this' }],
  });
  expect(html.match(/<del\b/g)).toHaveLength(count);
  expect(html.match(/<ins\b/g)).toHaveLength(count);
  expect(html.match(/id="diff:/g)).toHaveLength(1);
  // Allow for the document shell and the two line numbers plus markup per row.
  expect(Buffer.byteLength(html) - Buffer.byteLength(patch)).toBeLessThan(24 * 1024 + 48 * 2 * count);
});

test('metadata-only file changes have labels without empty disclosure controls', async () => {
  const patch =
    'diff --git a/before b/after\nsimilarity index 100%\nrename from before\nrename to after\n' +
    'diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n';
  const { html } = await render('diff', { patch });
  expect(html).toContain('before → after <small>(renamed)</small>');
  expect(html).toContain('logo.png <small>(binary)</small>');
  expect(html).not.toContain('<details');
});
