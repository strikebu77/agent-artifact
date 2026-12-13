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
  return { doc, children, annotations, cues, media, content };
}
