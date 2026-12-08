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
