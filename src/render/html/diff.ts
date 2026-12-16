import { includesLine, lineComments } from './code/notes.ts';
import { diffAnchor, escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import type { RenderContext } from '../context.ts';
import type { Labels } from '../locale.ts';
import { referenceLink } from '../references.ts';
import { heading, nodeIdAttribute } from './elements.ts';

type Diff = Extract<DocNode, { type: 'diff' }>;
type PatchFile = ReturnType<RenderContext['content']['patch']>[number];

function renderFile(node: Diff, file: PatchFile, labels: Labels, links: Set<string>) {
  const names = [file.before, file.after].filter((path) => path && path !== '/dev/null');
  const title = [...new Set(names)].join(' → ') || labels.patch;
  const lastLine = file.hunks.reduce(
    (last, hunk) => Math.max(last, hunk.oldStart + hunk.oldLines - 1, hunk.newStart + hunk.newLines - 1),
    1,
  );
  const digits = String(lastLine).length;
  const marks = [...(node.data.highlights ?? []), ...(node.data.comments ?? [])];

  function number(side: 'before' | 'after', line?: number) {
    const text = line === undefined ? '' : String(line);
    const padded = text.padStart(digits);
    if (line === undefined) return padded;
    const marked = marks.some((mark) => mark.side === side && includesLine(mark, line, line, file));
    if (!marked && !links.size) return padded;
    const anchor = diffAnchor(node.id, side, file[side] ?? '', line);
    return marked || links.has(anchor)
      ? ' '.repeat(digits - text.length) + `<span id="${anchor}">${text}</span>`
      : padded;
  }

  const hunks = file.hunks
    .map((hunk) => {
      let before = hunk.oldStart;
      let after = hunk.newStart;
      const range = `@@ -${before},${hunk.oldLines} +${after},${hunk.newLines} @@`;
      const lines = hunk.lines.map((value) => {
        const prefix = value[0];
        const source = prefix !== '+' && prefix !== '\\' ? before++ : undefined;
        const target = prefix !== '-' && prefix !== '\\' ? after++ : undefined;
        const tag = prefix === '+' ? 'ins' : prefix === '-' ? 'del' : 'span';
        const highlighted = node.data.highlights?.some((r) => includesLine(r, target, source, file));
        // Ordinary lines need only the two padded numbers. Only link targets
        // need addressable elements in the gutter.
        const numbers = number('before', source) + '  ' + number('after', target);
        const linked = numbers.includes('<');
        const attrs = (highlighted ? ' data-highlight' : '') + (linked ? '' : ` data-lines="${numbers}"`);
        const gutter = linked ? `<span class="line-number">${numbers}</span>` : '';
        return `<${tag}${attrs}>${gutter}${escape(value)}${lineComments(node, target, source, file)}</${tag}>`;
      });
      return `<span class="diff-head">${range}</span>${lines.join('')}`;
    })
    .join('');
  const label = `${escape(title)} <small>(${escape(labels.file[file.status])})</small>`;
  if (!hunks) return `<p class="diff-path">${label}</p>`;
  return [
    `<details open class="diff-file"><summary class="diff-path"><span>${label}</span></summary>`,
    `<pre class="code-view" tabindex="0"><code>${hunks}</code></pre></details>`,
  ].join('');
}

export function renderDiff(context: RenderContext, node: Diff, depth: number) {
  const links = new Set(context.content.lineAnchors.get(node.id));
  for (const id of context.reviews.get(node.id) ?? []) {
    const finding = context.doc.nodes[id]!;
    if (finding.type !== 'finding') continue;
    for (const ref of finding.data.references) {
      if (ref.target === node.id && ref.line !== undefined) links.add(referenceLink(context, ref).anchor);
    }
  }
  const files = context.content
    .patch(node)
    .map((file) => renderFile(node, file, context.locale.labels, links))
    .join('');
  return `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}${files}</div>`;
}
