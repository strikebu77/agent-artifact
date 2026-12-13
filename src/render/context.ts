import { assetAt, nodeAt, validateDocument } from '../document.ts';
import { originalVerifier, prepareAsset } from '../media.ts';
import type { PreparedAsset } from '../media.ts';
import type { DocNode, Document } from '../schema.ts';

export type RenderContext = ReturnType<typeof renderContext>;

export function renderContext(root: string, doc: Document, format: 'html' | 'md') {
  const content = validateDocument(doc, true, { cacheInline: format === 'html' });
  const pending = new Map<string, Promise<PreparedAsset>>();
  const verify = originalVerifier(root);
  const children = (node: DocNode) => node.children.map((id) => nodeAt(doc, id));
  const annotations = (node: Extract<DocNode, { type: 'image' }>) =>
    children(node).filter((child) => child.type === 'annotation');
  const cues = (node: Extract<DocNode, { type: 'video' }>) =>
    children(node)
      .filter((child) => child.type === 'cue')
      .sort((a, b) => a.data.startMs - b.data.startMs);
  const media = (node: Extract<DocNode, { type: 'image' | 'video' }>, forceLossless = false) => {
    const lossless = forceLossless || (node.type === 'image' && node.children.length > 0);
    const key = `${node.data.asset}:${lossless}`;
    let result = pending.get(key);
    if (!result) {
      result = prepareAsset(root, assetAt(doc, node.data.asset), lossless, verify);
      pending.set(key, result);
    }
    return result;
  };
  const artifact = doc.nodes[doc.root]!;
  const sources = artifact.type === 'artifact' ? (artifact.data.sources ?? []) : [];
  const bibliography = sources.map((source, index) => ({
    ...source,
    number: index + 1,
    backlinks: [] as string[],
  }));
  const lookup = new Map(bibliography.map((entry) => [entry.id, entry]));
  function citations(node: DocNode) {
    if (!('citations' in node.data)) return [];
    return [...new Set(node.data.citations)].map((id) => lookup.get(id)!);
  }
  const reviews = new Map<string, Set<string>>();
  const pendingNodes = [artifact];
  while (pendingNodes.length) {
    const current = pendingNodes.pop()!;
    if (current.type === 'finding') {
      for (const ref of current.data.references) {
        const links = reviews.get(ref.target) ?? new Set<string>();
        links.add(current.id);
        reviews.set(ref.target, links);
      }
    }
    for (const ref of citations(current)) ref.backlinks.push(current.id);
    for (const child of current.children.toReversed()) pendingNodes.push(doc.nodes[child]!);
  }
  function findingSummary(node: DocNode) {
    const findings = children(node).filter((c) => c.type === 'finding');
    const counts = new Map<string, number>();
    for (const item of findings)
      for (const key of [item.data.severity ?? 'unrated', item.data.status])
        counts.set(key, (counts.get(key) ?? 0) + 1);
    return [...counts].map(([key, count]) => count + ' ' + key).join(' · ');
  }
  return {
    doc,
    findingSummary,
    reviews,
    bibliography,
    citations,
    children,
    annotations,
    cues,
    media,
    content,
  };
}
