import { escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import { chartSvg } from '../chart-svg.ts';
import { heading, nodeIdAttribute } from './elements.ts';

type Chart = Extract<DocNode, { type: 'chart' }>;

function dataTable(data: Chart['data']) {
  const rows = data.series.flatMap((series) => {
    const name = escape(series.name);
    return series.points.map((point) => {
      const x = escape(String(point.x));
      const y = point.y === null ? '—' : escape(String(point.y));
      return `<tr><td>${name}</td><td>${x}</td><td>${y}</td></tr>`;
    });
  });
  if (!rows.length) return '';

  const x = escape(data.xLabel ?? 'X');
  const y = escape(data.yLabel ?? 'Y');
  return [
    '<details><summary>Data</summary>',
    '<div class="scroll"><table>',
    `<thead><tr><th>Series</th><th>${x}</th><th>${y}</th></tr></thead>`,
    `<tbody>${rows.join('')}</tbody>`,
    '</table></div></details>',
  ].join('');
}

export function renderChart(node: Chart, depth: number) {
  return [
    `<figure ${nodeIdAttribute(node)}>`,
    heading(node.data.title, depth),
    chartSvg(node.data),
    `<figcaption>${escape(node.data.description)}</figcaption>`,
    dataTable(node.data),
    '</figure>',
  ].join('');
}
