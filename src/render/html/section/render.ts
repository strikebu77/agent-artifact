import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { heading, nodeAnchor } from '../elements.ts';

type Section = Extract<DocNode, { type: 'section' }>;

function sectionList(context: RenderContext, section: Section): string {
  const sections = context.children(section).filter((child) => child.type === 'section');
  if (!sections.length) return '';
  const items = sections.map((child) => {
    const href = `#${nodeAnchor(child.id)}`;
    return `<li><a href="${href}">${escape(child.data.title)}</a>${sectionList(context, child)}</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

export function renderContents(context: RenderContext, root: Section) {
  const list = sectionList(context, root);
  if (!list) return '';
  return (
    '<nav class="report-contents" aria-labelledby="report-contents-title">' +
    `<h2 id="report-contents-title">Contents</h2>${list}</nav>`
  );
}

export function renderSectionHeading(section: Section, depth: number) {
  const title = escape(section.data.title);
  const href = `#${nodeAnchor(section.id)}`;
  return [
    '<div class="section-heading">',
    heading(section.data.title, depth),
    `<a class="section-permalink" href="${href}" title="Link to ${title}" aria-label="Link to ${title}">#</a>`,
    '</div>',
  ].join('');
}
