import type { Locale } from '../locale.ts';
import { escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import { chartSvg } from '../chart-svg.ts';
import { heading, nodeIdAttribute } from './elements.ts';

type Chart = Extract<DocNode, { type: 'chart' }>;

const theme = {
  ink: 'var(--ink-muted)',
  grid: 'var(--border)',
  surface: 'var(--surface)',
  series: [
    'var(--series-blue)',
    'var(--series-red)',
    'var(--series-green)',
    'var(--series-violet)',
    'var(--series-amber)',
    'var(--series-teal)',
  ],
  legendRadius: 0,
};

function dataTable(data: Chart['data'], { labels, formatValue }: Locale) {
  const numericX = data.series.every((series) => series.points.every((point) => typeof point.x === 'number'));
  const xAttributes = numericX ? ' data-numeric' : '';
  const rows = data.series.flatMap((series) => {
    const name = escape(series.name);
    return series.points.map((point) => {
      const x = escape(formatValue(point.x));
      const y = escape(formatValue(point.y, data.unit, data.decimals));
      return `<tr><td>${name}</td><td${xAttributes}>${x}</td><td data-numeric>${y}</td></tr>`;
    });
  });
  if (!rows.length) return '';

  const x = escape(data.xLabel ?? 'X');
  const y = escape(data.yLabel ?? 'Y');
  return [
    `<details><summary>${escape(labels.data)}</summary>`,
    '<div class="scroll" tabindex="0"><table>',
    `<thead><tr><th scope="col">${escape(labels.series)}</th><th scope="col"${xAttributes}>${x}</th><th scope="col" data-numeric>${y}</th></tr></thead>`,
    `<tbody>${rows.join('')}</tbody>`,
    '</table></div></details>',
  ].join('');
}

export function renderChart(node: Chart, depth: number, locale: Locale) {
  return [
    `<figure ${nodeIdAttribute(node)}>`,
    heading(node.data.title, depth),
    `<div class="scroll chart-plot" tabindex="0">${chartSvg(node.data, locale, theme)}</div>`,
    `<figcaption>${escape(node.data.description)}</figcaption>`,
    dataTable(node.data, locale),
    '</figure>',
  ].join('');
}
