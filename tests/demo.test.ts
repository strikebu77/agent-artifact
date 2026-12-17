import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { childrenOf, fields, types } from '../src/schema.ts';
import { readDocument } from '../src/store.ts';
import { validateArtifact } from '../src/validate.ts';

const demo = join(import.meta.dir, '..', 'demo');

test('offline demo covers the document schema and includes an anchor for every node', async () => {
  await validateArtifact(demo);
  const doc = await readDocument(demo);
  const nodes = Object.values(doc.nodes);
  expect(new Set(nodes.map((n) => n.type))).toEqual(new Set(types));

  const rowTypes = nodes
    .filter((n) => n.type === 'row')
    .flatMap((row) => row.children.map((id) => doc.nodes[id]!.type));
  expect(new Set(rowTypes)).toEqual(new Set(childrenOf.row));

  const html = await Bun.file(join(demo, 'artifact.html')).text();
  expect(doc.nodes[doc.root]).toMatchObject({ data: { lang: 'ru' } });
  expect(html.startsWith('<!doctype html><html lang="ru">')).toBe(true);
  expect(html.includes('aria-label="Содержание"')).toBe(true);
  expect(html.includes('<h2>Источники</h2>')).toBe(true);
  expect(html.includes('<code>exports/artifact.html</code>')).toBe(true);
  const anchors = new Set(Array.from(html.matchAll(/\bid="node:([^"]+)"/g), (match) => match[1]));
  expect(anchors).toEqual(new Set(Object.keys(doc.nodes)));
});

test('the offline demo embeds each original once and ships a precomputed comparison', async () => {
  const file = Bun.file(join(demo, 'artifact.html'));
  const html = await file.text();
  expect(file.size).toBeLessThan(650 * 1024);
  expect(html.match(/data:image\/webp;base64,/g)).toHaveLength(4);
  expect(html.match(/data:video\/webm;base64,/g)).toHaveLength(1);
  expect(html.match(/data-media-ref="/g)).toHaveLength(1);
  expect(html.includes('data-difference>Разница (15,82\u00a0%)</label>')).toBe(true);
  for (const obsolete of [
    'В две колонки',
    'Введите «повтор»',
    'type="search"',
    '@font-face',
    'getImageData(',
  ]) {
    expect(html.includes(obsolete)).toBe(false);
  }
});

test('demo includes every chart, comparison, callout and finding variant', async () => {
  const nodes = Object.values((await readDocument(demo)).nodes);
  const charts = nodes.filter((n) => n.type === 'chart');
  const comparisons = nodes.filter((n) => n.type === 'compare');
  const callouts = nodes.filter((n) => n.type === 'callout');
  const findings = nodes.filter((n) => n.type === 'finding');
  expect(new Set(charts.map((n) => n.data.kind))).toEqual(new Set(fields.chart.shape.kind.options));
  expect(new Set(comparisons.map((n) => n.data.layout))).toEqual(
    new Set(fields.compare.shape.layout.unwrap().options),
  );
  expect(new Set(callouts.map((n) => n.data.kind))).toEqual(
    new Set(fields.callout.shape.kind.unwrap().options),
  );
  expect(new Set(findings.map((n) => n.data.severity))).toEqual(
    new Set(fields.finding.shape.severity.unwrap().options),
  );
  expect(new Set(findings.map((n) => n.data.status))).toEqual(
    new Set(fields.finding.shape.status.unwrap().options),
  );
});
