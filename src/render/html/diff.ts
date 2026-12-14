import { includesLine, lineComments } from './code/notes.ts';
import { highlightedLines } from './code/highlight.ts';
import { diffAnchor, escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import type { RenderContext } from '../context.ts';
import type { Labels } from '../locale.ts';
import { heading, nodeIdAttribute } from './elements.ts';

type Diff = Extract<DocNode, { type: 'diff' }>;
type PatchFile = ReturnType<RenderContext['content']['patch']>[number];

function diffLineNumber(id: string, side: 'before' | 'after', path: string | undefined, line?: number) {
  const anchor = line === undefined ? '' : ` id="${diffAnchor(id, side, path ?? '', line)}"`;
  return `<span class="line-number"${anchor}>${line ?? ''}</span>`;
}

function renderHunk(node: Diff, file: PatchFile, hunk: PatchFile['hunks'][number]) {
  let before = hunk.oldStart;
  let after = hunk.newStart;
  const lines = hunk.lines.map((value) => {
    const prefix = value[0] ?? ' ';
    const source = prefix !== '+' && prefix !== '\\' ? before++ : undefined;
    const target = prefix !== '-' && prefix !== '\\' ? after++ : undefined;
    const style = prefix === '+' ? 'diff-add' : prefix === '-' ? 'diff-remove' : '';
    const left = diffLineNumber(node.id, 'before', file.before, source);
    const right = diffLineNumber(node.id, 'after', file.after, target);
    const lang = (file.after === '/dev/null' ? file.before : file.after)?.split('.').pop();
    const text = highlightedLines(value.slice(1), lang)[0];
    return `<span class="source-line ${style}"${node.data.highlights?.some((r) => includesLine(r, target, source, file)) ? ' data-highlight' : ''}>${left}${right}${escape(prefix)}${text}${lineComments(node, target, source, file)}</span>`;
  });
  const range = `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`;
  return `<span class="source-line diff-head">${range}</span>${lines.join('')}`;
}

function renderFile(node: Diff, file: PatchFile, labels: Labels) {
  const names = [file.before, file.after].filter((path) => path && path !== '/dev/null');
  const title = [...new Set(names)].join(' → ') || labels.patch;
  const hunks = file.hunks.map((hunk) => renderHunk(node, file, hunk)).join('');
  const lastLine = file.hunks.reduce(
    (last, hunk) => Math.max(last, hunk.oldStart + hunk.oldLines - 1, hunk.newStart + hunk.newLines - 1),
    1,
  );
  const digits = String(lastLine).length;
  const code = hunks
    ? `<pre class="code-view" tabindex="0" style="--line-number-digits:${digits}"><code>${hunks}</code></pre>`
    : '';
  return `<details open class="diff-file"><summary class="diff-path"><span>${escape(title)} <small>(${escape(labels.file[file.status])})</small></span></summary>${code}</details>`;
}

export function renderDiff(context: RenderContext, node: Diff, depth: number) {
  const files = context.content
    .patch(node)
    .map((file) => renderFile(node, file, context.locale.labels))
    .join('');
  return `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}${files}</div>`;
}
