import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { Labels } from '../../locale.ts';
import { heading, nodeIdAttribute, paragraph } from '../elements.ts';
import type { MermaidSvg } from './svg.ts';

type Mermaid = Extract<DocNode, { type: 'mermaid' }>;

export function renderMermaid(node: Mermaid, depth: number, diagram: MermaidSvg, labels: Labels) {
  const failed = 'error' in diagram;
  return [
    `<artifact-mermaid ${nodeIdAttribute(node)} class="block">`,
    heading(node.data.title, depth),
    failed
      ? `<p data-error>${escape(labels.diagramError)}: ${escape(diagram.error)}</p>`
      : `<div data-diagram>${diagram.svg}</div>`,
    `<pre data-diagram-source${failed ? '' : ' hidden'}>${escape(node.data.source)}</pre>`,
    paragraph(node.data.description),
    '</artifact-mermaid>',
  ].join('');
}
