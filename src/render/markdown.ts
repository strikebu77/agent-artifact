import { markdownCode, timecode } from '../content.ts';
import type { DocNode } from '../schema.ts';
import type { RenderContext } from './context.ts';
import type { MarkdownAssets } from './markdown-assets.ts';
import { referenceLink } from './references.ts';

const plain = (value: string) =>
  value.replace(/\s*\r?\n\s*/g, ' ').replace(/[\\`*_{}[\]<>#!|~&=+.-]/g, '\\$&');
const heading = (title: string | undefined, depth: number) =>
  title ? `${'#'.repeat(Math.min(6, depth))} ${plain(title)}\n\n` : '';
const anchor = (id: string) => `<a id="node:${id}"></a>\n\n`;
const paragraph = (value?: string) => (value ? `${plain(value)}\n\n` : '');
type MarkdownContext = RenderContext & { assets: Pick<MarkdownAssets, 'media' | 'chart'> };

export async function* markdown(
  context: MarkdownContext,
  node: DocNode,
  depth: number,
  comparisonSide?: string,
): AsyncGenerator<string> {
  const { labels, formatValue, metricValues } = context.locale;
  const cell = (value: string | number | null, format: { unit?: string; decimals?: number }) =>
    typeof value === 'string'
      ? plain(value)
      : formatValue(value, format.unit ? plain(format.unit) : undefined, format.decimals);
  const title = ('title' in node.data ? node.data.title : undefined) ?? comparisonSide;
  yield anchor(node.id);
  const returns = (id: string) =>
    [...(context.reviews.get(id) ?? [])].map((key) => ` [↩ ${plain(key)}](#node:${key})`).join('');
  if (context.reviews.has(node.id)) yield returns(node.id) + '\n\n';
  // Keep the fenced source verbatim. Inline line links land at the corresponding block.
  for (const fragment of context.content.lineAnchors.get(node.id) ?? []) {
    yield `<a id="${fragment}"></a>\n\n`;
  }
  yield heading(title, depth);
  const references = context
    .citations(node)
    .map((s) => ` [${s.number}](#source:${s.id})`)
    .join('');
  if (node.type === 'code' || node.type === 'diff') {
    const position = (note: { line: number; endLine?: number; path?: string; side?: 'before' | 'after' }) => {
      const range = note.endLine ? `${note.line}–${note.endLine}` : String(note.line);
      const side = note.side ? ` (${labels.diffSide[note.side]})` : '';
      return range + side + (note.path ? ' · ' + note.path : '');
    };
    for (const c of node.data.comments ?? []) yield paragraph(`${labels.line} ${position(c)} — ${c.text}`);
    for (const range of node.data.highlights ?? []) {
      yield paragraph(`${labels.highlight} ${position(range)}`);
    }
  }
  switch (node.type) {
    case 'artifact':
    case 'section':
      if (node.data.description) yield `${node.data.description}\n\n`;
      for (const child of context.children(node)) yield* markdown(context, child, depth + 1);
      if (node.type === 'artifact' && context.bibliography.length) {
        yield heading(labels.sources, 2);
        for (const s of context.bibliography) {
          const back = s.backlinks.map((id, i) => ` [↩${i + 1}](#node:${id})`).join('');
          yield `${s.number}. <a id="source:${s.id}"></a>[${plain(s.title)}](<${s.url}>)${back}\n`;
        }
      }
      break;
    case 'row':
      for (const child of context.children(node)) yield* markdown(context, child, depth);
      break;
    case 'compare':
      for (const [index, image] of context.children(node).entries())
        yield* markdown(context, image, depth + 1, index ? labels.after : labels.before);
      break;
    case 'metric': {
      const values = metricValues(node.data);
      yield paragraph(values.comparison ?? values.value);
      break;
    }
    case 'quote':
      yield '> ' + node.data.text.replaceAll('\n', '\n> ') + references + '\n\n';
      if (node.data.author) yield paragraph('— ' + node.data.author);
      break;
    case 'callout': {
      yield '> **' +
        labels.callout[node.data.kind] +
        '** ' +
        node.data.text.replaceAll('\n', '\n> ') +
        references +
        '\n\n';
      break;
    }
    case 'properties': {
      for (const entry of node.data.entries) yield `- **${plain(entry.label)}** ${plain(entry.value)}\n`;
      yield '\n';
      break;
    }
    case 'table': {
      const { columns, rows } = node.data;
      const line = (cells: string[]) => '| ' + cells.join(' | ') + ' |\n';
      yield line(columns.map((c) => plain(c.label)));
      yield line(columns.map((c) => (c.kind === 'number' ? '---:' : '---')));
      for (const row of rows) yield line(row.map((v, i) => cell(v, columns[i]!)));
      yield '\n';
      break;
    }
    case 'tab':
    case 'tabs':
    case 'details': {
      for (const child of context.children(node)) yield* markdown(context, child, depth + 1);
      break;
    }
    case 'checklist': {
      const items = context.children(node).filter((c) => c.type === 'check');
      yield context.locale.progress(items.filter((c) => c.data.done).length, items.length) + '\n\n';
      for (const item of items)
        yield `- [${item.data.done ? 'x' : ' '}] <a id="node:${item.id}"></a>${item.data.text.replaceAll('\n', '\n      ')}${returns(item.id)}\n`;
      yield '\n';
      break;
    }
    case 'steps':
      for (const [index, child] of context.children(node).entries()) {
        if (child.type !== 'step') continue;
        yield anchor(child.id) +
          returns(child.id) +
          (context.reviews.has(child.id) ? '\n\n' : '') +
          heading(`${index + 1}. ${child.data.title}`, depth + 1);
        if (child.data.description) yield child.data.description + '\n\n';
        for (const entry of context.children(child)) yield* markdown(context, entry, depth + 2);
      }
      break;
    case 'timeline': {
      for (const c of context.children(node))
        if (c.type === 'event')
          yield anchor(c.id) +
            heading(c.data.time + ' — ' + c.data.title, depth + 1) +
            paragraph(c.data.description) +
            (context.reviews.has(c.id) ? returns(c.id) + '\n\n' : '');
      break;
    }
    case 'gallery': {
      for (const child of context.children(node)) yield* markdown(context, child, depth + 1);
      break;
    }
    case 'text':
      yield `${node.data.text}${references}\n\n`;
      break;
    case 'list': {
      const items = context.children(node).filter((item) => item.type === 'item');
      for (const [index, item] of items.entries()) {
        const prefix = node.data.ordered ? `${index + 1}. ` : '- ';
        yield `${prefix}<a id="node:${item.id}"></a>${item.data.text.replaceAll('\n', `\n${' '.repeat(prefix.length)}`)}${returns(item.id)}\n`;
      }
      yield '\n';
      break;
    }
    case 'image': {
      const asset = await context.media(node, comparisonSide !== undefined);
      const annotations = context.annotations(node);
      const relative = await context.assets.media(asset, annotations);
      yield `![${plain(node.data.alt)}](${relative})\n\n${paragraph(node.data.caption)}`;
      for (const [index, entry] of annotations.entries())
        yield `${index + 1}. <a id="node:${entry.id}"></a>${plain(entry.data.description)}${returns(entry.id)}\n`;
      yield '\n';
      break;
    }
    case 'video': {
      const asset = await context.media(node);
      const relative = await context.assets.media(asset);
      yield `[${plain(title ?? labels.video)}](${relative})\n\n${paragraph(node.data.caption)}`;
      for (const entry of context.cues(node)) {
        const { startMs, endMs, description } = entry.data;
        yield `- <a id="node:${entry.id}"></a>${timecode(startMs)}${endMs === undefined ? '' : `–${timecode(endMs)}`} — ${plain(description)}${returns(entry.id)}\n`;
      }
      yield '\n';
      break;
    }
    case 'code':
      yield `${paragraph(node.data.path)}${markdownCode(node.data.source, node.data.language)}\n\n`;
      break;
    case 'diff':
      yield `${markdownCode(node.data.patch, 'diff')}\n\n`;
      break;
    case 'mermaid':
      yield `${markdownCode(node.data.source, 'mermaid')}\n\n${paragraph(node.data.description)}`;
      break;
    case 'chart': {
      const relative = await context.assets.chart(node.data);
      yield `![${plain(node.data.title)}](${relative})\n\n${paragraph(node.data.description)}`;
      for (const t of node.data.thresholds ?? [])
        yield paragraph(t.label + ' ' + formatValue(t.value, node.data.unit, node.data.decimals));
      const table = node.data.series.flatMap((series) =>
        series.points.map(
          (point) =>
            `| ${plain(series.name)} | ${plain(formatValue(point.x))} | ${cell(point.y, node.data)} |`,
        ),
      );
      if (table.length)
        yield `| ${labels.series} | ${plain(node.data.xLabel ?? 'X')} | ${plain(node.data.yLabel ?? 'Y')} |\n| --- | --- | --- |\n${table.join('\n')}\n\n`;
      break;
    }
    case 'findings':
      if (!node.children.length) {
        yield labels.noFindings + '\n\n';
        break;
      }
      for (const group of context.findingSummary(node)) yield paragraph(group.join(' · '));
      for (const child of context.children(node)) yield* markdown(context, child, depth + 1);
      break;
    case 'finding': {
      yield paragraph(labels.finding[node.data.status]);
      if (node.data.severity) yield paragraph(labels.finding[node.data.severity]);
      yield paragraph(node.data.description) + paragraph(node.data.recommendation);
      for (const reference of node.data.references) {
        const link = referenceLink(context, reference);
        // Markdown viewers vary in anchor support; keep the path and line readable.
        yield `- [${plain(link.label)}](#node:${reference.target})\n`;
      }
      yield '\n';
      break;
    }
  }
}
