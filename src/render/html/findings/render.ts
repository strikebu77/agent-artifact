import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { referenceLink } from '../../references.ts';
import { heading, listRow, nodeIdAttribute, paragraph, reportList } from '../elements.ts';

type Finding = Extract<DocNode, { type: 'finding' }>;
type Findings = Extract<DocNode, { type: 'findings' }>;

function findingContent(context: RenderContext, node: Finding, depth: number) {
  const { title, severity, description, recommendation, references } = node.data;
  const { finding } = context.locale.labels;
  const links = references
    .map((reference) => ({ ...referenceLink(context, reference), target: reference.target }))
    .map(
      ({ anchor, label, target }) =>
        `<li><a href="#${escape(anchor)}" data-evidence="node:${target}">${escape(label)}</a></li>`,
    )
    .join('');
  return [
    heading(title, depth),
    severity
      ? `<span class="finding-severity" data-severity="${severity}">${escape(finding[severity])}</span>`
      : '',
    ` <span class="media-caption" data-status="${node.data.status}">${escape(finding[node.data.status])}</span>`,
    paragraph(description),
    paragraph(recommendation),
    links ? `<ul>${links}</ul>` : '',
  ].join('');
}

export function renderFindings(context: RenderContext, node: Findings, depth: number) {
  const rows = context
    .children(node)
    .filter((child) => child.type === 'finding')
    .map((finding, index) => listRow(finding, findingContent(context, finding, depth + 1), index + 1))
    .join('');
  const summary = rows
    ? context
        .findingSummary(node)
        .map((group) => group.map((item) => `<span>${escape(item)}</span>`).join(' · '))
        .join('<br>')
    : '';
  const content = rows
    ? reportList('ol', rows, 'findings-list')
    : paragraph(context.locale.labels.noFindings);
  const caption = summary ? `<p class="media-caption finding-summary">${summary}</p>` : '';
  return `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}${caption}${content}</div>`;
}
