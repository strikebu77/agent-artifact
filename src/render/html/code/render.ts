import { includesLine, lineComments } from './notes.ts';
import { highlightedLines } from './highlight.ts';
import { codeAnchor, escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { Labels } from '../../locale.ts';
import { heading, nodeIdAttribute } from '../elements.ts';

type Code = Extract<DocNode, { type: 'code' }>;

export function renderCode(node: Code, depth: number, labels: Labels) {
  const { source, firstLine, path, title } = node.data;
  const sourceLines = highlightedLines(source, node.data.language);
  const lineNumberDigits = String(firstLine + sourceLines.length - 1).length;
  const lines = sourceLines
    .map((line, index) => {
      const number = firstLine + index;
      const anchor = codeAnchor(node.id, number);
      return (
        `<span id="${anchor}" class="source-line"${node.data.highlights?.some((r) => includesLine(r, number)) ? ' data-highlight' : ''}>` +
        `<span class="line-number" aria-hidden="true">${number}</span>${line}${lineComments(node, number)}</span>`
      );
    })
    .join('');
  const copySource = JSON.stringify(source).replaceAll('<', '\\u003c');
  return [
    `<artifact-code ${nodeIdAttribute(node)} class="block">`,
    heading(title, depth),
    '<div class="code-toolbar">',
    path ? `<p class="code-path">${escape(path)}</p>` : '',
    `<button type="button" data-variant="primary" data-copy-code hidden>${escape(labels.copyCode)}</button>`,
    '</div>',
    `<pre class="code-view" tabindex="0" style="--line-number-digits:${lineNumberDigits}"><code>${lines}</code></pre>`,
    `<script type="application/json" data-code-source>${copySource}</script>`,
    '</artifact-code>',
  ].join('');
}
