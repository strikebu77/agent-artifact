import type { RenderContext } from '../context.ts';
import { escape, nodeAnchor } from '../../content.ts';
import type { DocNode } from '../../schema.ts';

export function nodeIdAttribute(node: DocNode) {
  return `id="${nodeAnchor(node.id)}"`;
}

export function heading(title: string | undefined, depth: number, anchor?: string) {
  if (!title) return '';
  const level = Math.min(6, depth);
  const text = escape(title);
  const content = anchor ? `<a class="section-permalink" href="#${escape(anchor)}">${text}</a>` : text;
  return `<h${level}>${content}</h${level}>`;
}

export function paragraph(text?: string) {
  return text ? `<p>${escape(text)}</p>` : '';
}

export function reportList(tag: 'ol' | 'ul', rowsHtml: string, variant?: string) {
  const classes = variant ? `report-list ${escape(variant)}` : 'report-list';
  return `<${tag} class="${classes}" role="list">${rowsHtml}</${tag}>`;
}

export function listRow(node: DocNode, contentHtml: string, number?: number) {
  const marker =
    number === undefined
      ? '<span class="report-list-label" aria-hidden="true">•</span>'
      : `<span class="report-list-label">${number}</span>`;
  return `<li ${nodeIdAttribute(node)} class="report-list-row">${marker} <div class="report-list-content">${contentHtml}</div></li>`;
}

export function citations(context: RenderContext, node: DocNode) {
  return context
    .citations(node)
    .map((s) => ` <sup><a href="#source:${s.id}">[${s.number}]</a></sup>`)
    .join('');
}
export function sources(context: RenderContext) {
  if (!context.bibliography.length) return '';
  const { labels } = context.locale;
  const entries = context.bibliography.map((s) => {
    const links = s.backlinks
      .map(
        (id, i) =>
          ` <a href="#node:${id}" aria-label="${escape(labels.returnToCitation)} ${i + 1}">↩${i + 1}</a>`,
      )
      .join('');
    return `<li id="source:${s.id}"><a href="${escape(s.url)}">${escape(s.title)}</a>${links}</li>`;
  });
  return `<footer><h2>${escape(labels.sources)}</h2><ol>${entries.join('')}</ol></footer>`;
}
