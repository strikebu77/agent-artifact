import { highlightedLines } from './code/highlight.ts';
import { diffAnchor, escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import type { RenderContext } from '../context.ts';
import { heading, nodeIdAttribute } from './elements.ts';

type Diff = Extract<DocNode, { type: 'diff' }>;
type PatchFile = ReturnType<RenderContext['content']['patch']>[number];

function diffLineNumber(id: string, side: 'before' | 'after', path: string | undefined, line?: number) {
  const anchor = line === undefined ? '' : ` id="${diffAnchor(id, side, path ?? '', line)}"`;
  return `<span class="line-number"${anchor}>${line ?? ''}</span>`;
}

function renderHunk(id: string, file: PatchFile, hunk: PatchFile['hunks'][number]) {
  let before = hunk.oldStart;
  let after = hunk.newStart;
  const lines = hunk.lines.map((value) => {
    const prefix = value[0] ?? ' ';
    const source = prefix !== '+' && prefix !== '\\' ? before++ : undefined;
    const target = prefix !== '-' && prefix !== '\\' ? after++ : undefined;
    const style = prefix === '+' ? 'diff-add' : prefix === '-' ? 'diff-remove' : '';
    const left = diffLineNumber(id, 'before', file.before, source);
    const right = diffLineNumber(id, 'after', file.after, target);
    const lang = (file.after === '/dev/null' ? file.before : file.after)?.split('.').pop();
    const text = highlightedLines(value.slice(1), lang)[0];
    return `<span class="source-line ${style}">${left}${right}${escape(prefix)}${text}</span>`;
  });
  const range = `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`;
  return `<span class="source-line diff-head">${range}</span>${lines.join('')}`;
}

function renderFile(id: string, file: PatchFile) {
  const names = [file.before, file.after].filter((path) => path && path !== '/dev/null');
  const title = [...new Set(names)].join(' → ') || 'Patch';
  const hunks = file.hunks.map((hunk) => renderHunk(id, file, hunk)).join('');
  const lastLine = file.hunks.reduce(
    (last, hunk) => Math.max(last, hunk.oldStart + hunk.oldLines - 1, hunk.newStart + hunk.newLines - 1),
    1,
  );
  const digits = String(lastLine).length;
  const code = hunks
    ? `<pre class="code-view" tabindex="0" style="--line-number-digits:${digits}"><code>${hunks}</code></pre>`
    : '';
  return `<article><h4 class="diff-path">${escape(title)} <small>(${file.status})</small></h4>${code}</article>`;
}

export function renderDiff(context: RenderContext, node: Diff, depth: number) {
  const files = context.content
    .patch(node)
    .map((file) => renderFile(node.id, file))
    .join('');
  return `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}${files}</div>`;
}
