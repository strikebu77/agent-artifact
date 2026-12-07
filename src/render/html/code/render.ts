import { codeAnchor, escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import { heading, nodeIdAttribute, paragraph } from '../elements.ts';

type Code = Extract<DocNode, { type: 'code' }>;

export function renderCode(node: Code, depth: number) {
  const { source, firstLine, path, title } = node.data;
  const lines = source
    .split('\n')
    .map((line, index) => {
      const number = firstLine + index;
      const anchor = codeAnchor(node.id, number);
      return (
        `<span id="${anchor}" class="source-line">` +
        `<span class="line-number" aria-hidden="true">${number}</span>${escape(line)}</span>`
      );
    })
    .join('');
  const copySource = JSON.stringify(source).replaceAll('<', '\\u003c');
  return [
    `<artifact-code ${nodeIdAttribute(node)} class="block">`,
    heading(title, depth),
    paragraph(path),
    '<button type="button" data-copy-code hidden>Copy code</button>',
    `<pre><code>${lines}</code></pre>`,
    `<script type="application/json" data-code-source>${copySource}</script>`,
    '</artifact-code>',
  ].join('');
}
