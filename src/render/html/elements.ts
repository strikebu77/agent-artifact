import { escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';

export function nodeAnchor(id: string) {
  return `node:${id}`;
}

export function nodeIdAttribute(node: DocNode) {
  return `id="${nodeAnchor(node.id)}"`;
}

export function heading(title: string | undefined, depth: number) {
  const level = Math.min(6, depth);
  return title ? `<h${level}>${escape(title)}</h${level}>` : '';
}

export function paragraph(text?: string) {
  return text ? `<p>${escape(text)}</p>` : '';
}
