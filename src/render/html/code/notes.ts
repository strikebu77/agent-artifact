import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
type Range = NonNullable<Extract<DocNode, { type: 'code' }>['data']['highlights']>[number];
export function includesLine(
  range: Range,
  after?: number,
  before?: number,
  file?: { before?: string; after?: string },
) {
  const line = range.side === 'before' ? before : after;
  if (range.path && range.side && range.path !== file?.[range.side]) return false;
  return line !== undefined && line >= range.line && line <= (range.endLine ?? range.line);
}

export function lineComments(
  node: Extract<DocNode, { type: 'code' | 'diff' }>,
  after?: number,
  before?: number,
  file?: { before?: string; after?: string },
) {
  return (
    node.data.comments
      ?.filter((c) => includesLine(c, after, before, file))
      .map((c) => `<span class="line-comment" data-side="${c.side ?? ''}">${escape(c.text)}</span>`)
      .join('') ?? ''
  );
}
