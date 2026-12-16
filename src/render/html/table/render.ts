import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { Locale } from '../../locale.ts';
import { heading, nodeIdAttribute } from '../elements.ts';

export const hasTableSearch = (node: DocNode) => node.type === 'table' && node.data.rows.length >= 10;

export function renderTable(node: Extract<DocNode, { type: 'table' }>, depth: number, locale: Locale) {
  const { columns, rows, title } = node.data;
  const label = escape(locale.labels.controls.filterRows);
  const search = hasTableSearch(node)
    ? `<input type="search" placeholder="${label}" aria-label="${label}">`
    : '';
  const numeric = (i: number) => (columns[i]!.kind === 'number' ? ' data-numeric' : '');
  const headers = columns.map((col, i) => `<th scope="col"${numeric(i)}>${escape(col.label)}</th>`).join('');
  const body = rows
    .map(
      (row) =>
        '<tr>' +
        row
          .map((v, i) => {
            const { unit, decimals } = columns[i]!;
            const attr = v === null ? ' data-missing' : typeof v === 'number' ? ` data-value="${v}"` : '';
            return `<td${numeric(i)}${attr}>${escape(locale.formatValue(v, unit, decimals))}</td>`;
          })
          .join('') +
        '</tr>',
    )
    .join('');
  return `<div ${nodeIdAttribute(node)} class="block" data-table>${heading(title, depth)}${search}<div class="scroll" tabindex="0"><table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}
