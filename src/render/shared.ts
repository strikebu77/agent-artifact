import { assetAt, nodeAt, validateDocument } from '../document.ts';
import { codeAnchor, diffAnchor } from '../content.ts';
import { prepareAsset } from '../media.ts';
import type { PreparedAsset } from '../media.ts';
import type { DocNode, Document } from '../schema.ts';

export type RenderContext = ReturnType<typeof renderContext>;

export function renderContext(root: string, doc: Document, format: 'html' | 'md') {
  const content = validateDocument(doc, true, { cacheInline: format === 'html' });
  const pending = new Map<string, Promise<PreparedAsset>>();
  const children = (node: DocNode) => node.children.map((id) => nodeAt(doc, id));
  const media = (node: Extract<DocNode, { type: 'image' | 'video' }>, forceLossless = false) => {
    const lossless = forceLossless || (node.type === 'image' && node.children.length > 0);
    const key = `${node.data.asset}:${lossless}`;
    let result = pending.get(key);
    if (!result) {
      result = prepareAsset(root, assetAt(doc, node.data.asset), lossless);
      pending.set(key, result);
    }
    return result;
  };
  return { root, doc, children, media, content };
}

export function referenceLink(
  context: RenderContext,
  reference: Extract<DocNode, { type: 'finding' }>['data']['references'][number],
) {
  const target = nodeAt(context.doc, reference.target);
  const title = 'title' in target.data ? target.data.title : undefined;
  if (reference.line !== undefined && target.type === 'diff' && reference.side) {
    const path = reference.path ?? context.content.patch(target)[0]?.[reference.side] ?? '';
    return {
      anchor: diffAnchor(target.id, reference.side, path, reference.line),
      label: `${path || title || target.id}:${reference.line} (${reference.side})`,
    };
  }
  if (reference.line !== undefined && target.type === 'code') {
    return {
      anchor: codeAnchor(target.id, reference.line),
      label: `${target.data.path ?? title ?? target.id}:${reference.line}`,
    };
  }
  const name = title ?? ('description' in target.data ? target.data.description : undefined);
  return { anchor: `node:${target.id}`, label: name ?? target.id };
}
