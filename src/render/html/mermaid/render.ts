import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import { heading, nodeIdAttribute, paragraph } from '../elements.ts';
import type { MermaidSvg } from './svg.ts';

type Mermaid = Extract<DocNode, { type: 'mermaid' }>;

export function renderMermaid(node: Mermaid, depth: number, diagram: MermaidSvg) {
  const failed = 'error' in diagram;
  return [
    `<artifact-mermaid ${nodeIdAttribute(node)} class="block">`,
    heading(node.data.title, depth),
    failed
      ? `<p data-error>Unable to render diagram: ${escape(diagram.error)}</p>`
      : `<div data-diagram>${diagram.svg}</div>`,
    `<pre data-diagram-source${failed ? '' : ' hidden'}>${escape(node.data.source)}</pre>`,
    paragraph(node.data.description),
    '</artifact-mermaid>',
  ].join('');
}
