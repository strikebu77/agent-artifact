import { escape, nodeAnchor } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { heading } from '../elements.ts';

type Section = Extract<DocNode, { type: 'section' | 'artifact' }>;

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
  if (context.sectionCount < 2) return '';
  const list = sectionList(context, root);
  return `<nav class="report-contents" aria-label="${escape(context.locale.labels.contents)}">${list}</nav>`;
}

export function renderSectionHeading(section: Section, depth: number, icon?: string) {
  const title = heading(section.data.title, depth, nodeAnchor(section.id));
  return `<div class="section-heading">${title}${icon ?? ''}</div>`;
}
