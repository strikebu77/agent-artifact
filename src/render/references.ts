import { codeAnchor, diffAnchor } from '../content.ts';
import { nodeAt } from '../document.ts';
import type { DocNode } from '../schema.ts';
import type { RenderContext } from './context.ts';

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
      label: `${path || title || target.id}:${reference.line} (${context.locale.labels.diffSide[reference.side]})`,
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
