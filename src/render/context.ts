import { assetAt, nodeAt, validateDocument } from '../document.ts';
import { originalVerifier, prepareAsset } from '../media.ts';
import type { PreparedAsset } from '../media.ts';
import type { DocNode, Document } from '../schema.ts';
import { localeFor } from './locale.ts';

export type RenderContext = ReturnType<typeof renderContext>;

export const hasFindingSummary = (node: DocNode) => node.type === 'findings' && node.children.length >= 3;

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
  // The same original can be shown both on its own and in a comparison.
  // Choose the highest required fidelity before streaming the first occurrence.
  const losslessImages = new Set<string>();
  const firstMedia = new Map<string, string>();
  const mediaRefs = new Map<string, string>();
  const media = (node: Extract<DocNode, { type: 'image' | 'video' }>, forceLossless = false) => {
    const asset = assetAt(doc, node.data.asset);
    const lossless =
      forceLossless ||
      (node.type === 'image' && (node.children.length > 0 || losslessImages.has(asset.hash)));
    const key = `${node.data.asset}:${lossless}`;
    let result = pending.get(key);
    if (!result) {
      result = prepareAsset(root, asset, lossless, verify);
      pending.set(key, result);
    }
    return result;
  };
  const artifact = doc.nodes[doc.root]!;
  const locale = localeFor(artifact.type === 'artifact' ? artifact.data.lang : undefined);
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
  let sectionCount = 0;
  const pendingNodes = [artifact];
  while (pendingNodes.length) {
    const current = pendingNodes.pop()!;
    if (current.type === 'section') sectionCount++;
    if (format === 'html') {
      if (current.type === 'compare') {
        for (const image of children(current)) {
          if (image.type === 'image') losslessImages.add(assetAt(doc, image.data.asset).hash);
        }
      }
      if (current.type === 'image' || current.type === 'video') {
        const { hash } = assetAt(doc, current.data.asset);
        if (current.type === 'image' && current.children.length) losslessImages.add(hash);
        const first = firstMedia.get(hash);
        if (first) mediaRefs.set(current.id, first);
        else firstMedia.set(hash, current.id);
      }
    }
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
    if (!hasFindingSummary(node)) return [];
    const findings = children(node).filter((c) => c.type === 'finding');
    const { labels, formatValue } = locale;
    const summarize = (field: 'severity' | 'status') => {
      const counts = new Map<keyof typeof labels.finding, number>();
      for (const item of findings) {
        const key = item.data[field] ?? 'unrated';
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return [...counts].map(([key, count]) => labels.findingCount(labels.finding[key], formatValue(count)));
    };
    return [summarize('severity'), summarize('status')];
  }
  return {
    doc,
    locale,
    sectionCount,
    findingSummary,
    reviews,
    bibliography,
    citations,
    children,
    annotations,
    cues,
    media,
    mediaRefs,
    content,
  };
}
