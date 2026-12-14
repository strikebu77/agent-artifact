import { expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { newDocument, mutate } from '../src/document.ts';
import { chartSvg } from '../src/render/chart-svg.ts';
import { renderContext } from '../src/render/context.ts';
import { renderHtml } from '../src/render/html/page.ts';
import { localeFor } from '../src/render/locale.ts';
import { artifactCli, directory } from './helpers.ts';

test('Russian exports localize generated text and chart assets while preserving author data', async () => {
  const folder = await directory();
  try {
    const { ok, markdown } = artifactCli(folder);
    const id = 'guide';
    await ok(['create', id, '--lang', 'ru-RU', '--title', 'Original title']);
    const patch = '--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n-old\n+new\n';
    const operations = [
      {
        op: 'update',
        id: 'root',
        ifRevision: 1,
        field: 'sources',
        value: [{ id: 'ref', title: 'Source title', url: 'https://example.org/' }],
      },
      { op: 'add', type: 'section', id: 's', data: { title: 'Evidence' } },
      {
        op: 'add',
        type: 'callout',
        parent: 's',
        data: { kind: 'warning', text: 'Keep this', citations: ['ref'] },
      },
      {
        op: 'add',
        type: 'metric',
        parent: 's',
        data: { title: 'Time', value: 3.5, baseline: 1, decimals: 2, unit: 'ms' },
      },
      {
        op: 'add',
        type: 'table',
        parent: 's',
        data: {
          columns: [{ label: 'Price', kind: 'number', decimals: 2 }],
          rows: [[1234.5], [null]],
        },
      },
      {
        op: 'add',
        type: 'chart',
        parent: 's',
        data: {
          title: 'Cost',
          description: 'Estimates',
          kind: 'scatter',
          unit: 'ms',
          decimals: 2,
          thresholds: [{ label: 'Budget', value: 2.5 }],
          series: [{ name: 'Team', points: [{ x: 1.25, y: 1.5 }] }],
        },
      },
      {
        op: 'add',
        type: 'code',
        parent: 's',
        data: {
          source: 'const x = 1.25;',
          language: 'ts',
          comments: [{ line: 1, text: 'Keep this' }],
        },
      },
      {
        op: 'add',
        type: 'diff',
        parent: 's',
        id: 'patch',
        data: { patch, highlights: [{ side: 'after', line: 1 }] },
      },
      { op: 'add', type: 'findings', parent: 's', id: 'issues', data: {} },
      {
        op: 'add',
        type: 'finding',
        parent: 'issues',
        data: {
          title: 'Review',
          description: 'Check the patch',
          status: 'fixed',
          severity: 'high',
          references: [{ target: 'patch', side: 'after', line: 1 }],
        },
      },
    ];
    await ok(['apply', id, '--input', '-'], JSON.stringify(operations));
    const out = join(folder, 'artifact.html');
    await ok(['export', id, '--format', 'html', '--out', out]);
    const html = await Bun.file(out).text();
    const bundle = await markdown(id);
    const md = await Bun.file(bundle.entry).text();
    const path = /!\[Cost\]\((assets\/\w+\.svg)\)/.exec(md)![1]!;
    const svg = await Bun.file(join(bundle.path, path)).text();
    for (const text of [
      'Original title',
      'Keep this',
      'Внимание',
      'Источники',
      'Исправлено — 1',
      '1,00 ms → 3,50 ms',
      '1\u00a0234,50',
    ]) {
      expect(html.includes(text)).toBe(true);
      expect(md).toContain(text);
    }
    for (const text of [
      '<html lang="ru-RU">',
      'aria-label="Содержание"',
      'aria-label="Вернуться к ссылке 1"',
      'data-value="1234.5"',
      'data-status="fixed">Исправлено',
      'data-severity="high">Высокая',
      'data-copy-code hidden>Копировать код',
      '<summary>Данные</summary>',
      '(изменён)',
      'file.ts:1 (после правки)',
    ]) {
      expect(html.includes(text)).toBe(true);
    }
    for (const text of ['lang="ru-RU"', 'Team: 1,25 · 1,50 ms', 'Budget 2,50 ms', '>1,25</text>']) {
      expect(html.includes(text)).toBe(true);
      expect(svg).toContain(text);
    }
    expect(md).toContain('| Ряд | X | Y |');
    expect(md).toContain('| Team | 1,25 | 1,50 ms |');
    expect(md).toContain('Строка 1 — Keep this');
    expect(md).toContain('Выделение 1 (после правки)');
    expect(md).toContain('```ts\nconst x = 1.25;\n```');
    expect(md).toContain(patch);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('each export keeps its language tag and number format when labels fall back to English', async () => {
  async function render(lang?: string) {
    const doc = newDocument('Example', undefined, lang);
    mutate(doc, { op: 'add', type: 'section', id: 's', data: { title: 'Section' } });
    mutate(doc, { op: 'add', type: 'metric', parent: 's', data: { title: 'Price', value: 1234.5 } });
    const html = (await Array.fromAsync(renderHtml(renderContext('.', doc, 'html')))).join('');
    return [
      /<html lang="([^"]+)"/.exec(html)?.[1],
      /<nav [^>]+aria-label="([^"]+)"/.exec(html)?.[1],
      /<figcaption>Price<\/figcaption><h3>([^<]+)<\/h3>/.exec(html)?.[1],
    ];
  }
  expect(await Promise.all([render('de-DE'), render('ru'), render(), render('zz-ZZ')])).toEqual([
    ['de-DE', 'Contents', '1.234,5'],
    ['ru', 'Содержание', '1\u00a0234,5'],
    ['en', 'Contents', '1,234.5'],
    ['zz-ZZ', 'Contents', '1,234.5'],
  ]);
});

test('localized numbers preserve precision, signs, missing values and zero', () => {
  const locale = localeFor('ru');
  expect(locale.formatValue(0.1234567890123456)).toBe('0,1234567890123456');
  expect(locale.formatValue(1.25e-8)).toBe('1,25E-8');
  expect(locale.formatValue(null, 'ms')).toBe('—');
  expect(locale.formatValue(-0.001, 'ms', 2)).toBe('0,00 ms');
  expect(localeFor('en-u-nu-arab').progress(1, 2)).toBe('١ / ٢');
  expect(locale.metricValues({ value: 0.3, baseline: 0.1 }).comparison).toBe('0,1 → 0,3 (+0,2)');
  expect(locale.metricValues({ value: 0.3, baseline: 0.301, decimals: 2 }).comparison).toBe(
    '0,30 → 0,30 (0,00)',
  );
  const chart = { kind: 'pie', title: 'Parts', description: 'Test' } as const;
  expect(chartSvg({ ...chart, series: [] }, locale)).toContain('Нет данных');
  const svg = chartSvg({ ...chart, series: [{ name: 'Time', points: [{ x: 1.5, y: 2.5 }] }] }, locale);
  expect(svg).toContain('aria-label="1,5"');
  expect(svg).toContain('<title>1,5: 2,5</title>');
});
