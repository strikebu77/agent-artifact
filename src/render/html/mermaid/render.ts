import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import { heading, nodeIdAttribute, paragraph } from '../elements.ts';

type Mermaid = Extract<DocNode, { type: 'mermaid' }>;

export function renderMermaid(node: Mermaid, depth: number) {
  return [
    `<artifact-mermaid ${nodeIdAttribute(node)} class="block">`,
    heading(node.data.title, depth),
    '<div data-diagram></div><p data-error aria-live="polite"></p>',
    `<pre data-diagram-source>${escape(node.data.source)}</pre>`,
    paragraph(node.data.description),
    '</artifact-mermaid>',
  ].join('');
}
