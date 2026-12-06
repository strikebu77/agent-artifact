import { childrenOf, fields, nodeSchema } from './schema.ts';
import type { Asset, DocNode, Document, Operation } from './schema.ts';
import { ArtifactError, validated } from './errors.ts';
import { inline, patchFiles } from './content.ts';

export function nodeAt(doc: Document, id: string): DocNode {
  if (!Object.hasOwn(doc.nodes, id))
    throw new ArtifactError('NODE_NOT_FOUND', 'Node does not exist.', { id });
  return doc.nodes[id]!;
}

export function assetAt(doc: Document, id: string): Asset {
  if (!Object.hasOwn(doc.assets, id))
    throw new ArtifactError('ASSET_NOT_FOUND', 'Asset does not exist.', { id });
  return doc.assets[id]!;
}

export function newDocument(title: string): Document {
  return {
    schemaVersion: 1,
    revision: 1,
    root: 'root',
    assets: {},
    nodes: {
      root: {
        id: 'root',
        type: 'section',
        revision: 1,
        children: [],
        data: validated(fields.section, { title }),
      },
    },
  };
}

function inspectContent(cacheInline: boolean) {
  const patches = new Map<DocNode, ReturnType<typeof patchFiles>>();
  const codeLines = new Map<DocNode, number>();
  const rendered = cacheInline ? new Map<string, string>() : undefined;
  return {
    patch(node: Extract<DocNode, { type: 'diff' }>) {
      let files = patches.get(node);
      if (!files) {
        files = patchFiles(node.data.patch);
        patches.set(node, files);
      }
      return files;
    },
    lineCount(node: Extract<DocNode, { type: 'code' }>) {
      let count = codeLines.get(node);
      if (count === undefined) {
        count = node.data.source.split('\n').length;
        codeLines.set(node, count);
      }
      return count;
    },
    inline(text: string) {
      const cached = rendered?.get(text);
      if (cached !== undefined) return cached;
      const html = inline(text);
      rendered?.set(text, html);
      return html;
    },
  };
}

type Content = ReturnType<typeof inspectContent>;

function checkReferences(doc: Document, node: Extract<DocNode, { type: 'finding' }>, content: Content) {
  for (const reference of node.data.references) {
    const target = nodeAt(doc, reference.target);
    if (reference.line === undefined) {
      if (reference.path || reference.side)
        throw new ArtifactError('INVALID_REFERENCE', 'A diff path or side requires a line number.', {
          id: node.id,
          ...reference,
        });
      continue;
    }
    let exists = false;
    if (target.type === 'code' && !reference.side && !reference.path) {
      exists =
        reference.line >= target.data.firstLine &&
        reference.line < target.data.firstLine + content.lineCount(target);
    }
    if (target.type === 'diff' && reference.side) {
      const side = reference.side;
      const files = content.patch(target);
      exists = files.some(
        (file) =>
          (reference.path ? file[side] === reference.path : files.length === 1) &&
          file.hunks.some((hunk) => {
            const start = side === 'before' ? hunk.oldStart : hunk.newStart;
            const count = side === 'before' ? hunk.oldLines : hunk.newLines;
            return reference.line! >= start && reference.line! < start + count;
          }),
      );
    }
    if (!exists)
      throw new ArtifactError(
        'INVALID_REFERENCE',
        'Referenced line is absent. Use the diff side and path for a multi-file patch.',
        { id: node.id, ...reference },
      );
  }
}

function validateNode(
  doc: Document,
  node: DocNode,
  parent: DocNode | undefined,
  exporting: boolean,
  content: Content,
) {
  const invalid = (code: string, message: string, field?: string): never => {
    throw new ArtifactError(code, message, { id: node.id, ...(field ? { field } : {}) });
  };
  if (node.type === 'text' || node.type === 'item') content.inline(node.data.text);
  if (node.type === 'section' && node.data.description) content.inline(node.data.description);
  if (node.type === 'diff') content.patch(node);
  if (node.type === 'image' || node.type === 'video') {
    if (assetAt(doc, node.data.asset).kind !== node.type)
      invalid('ASSET_KIND', `Expected an ${node.type} asset.`, 'asset');
  }
  if (node.type === 'compare' && (node.children.length > 2 || (exporting && node.children.length !== 2))) {
    invalid('COMPARE_ITEMS', 'Comparison requires two images for export.');
  }
  if (node.type === 'cue' && parent?.type === 'video') {
    const duration = assetAt(doc, parent.data.asset).durationMs!;
    const { startMs, endMs } = node.data;
    if (startMs > duration || (endMs !== undefined && (endMs <= startMs || endMs > duration))) {
      invalid(
        'INVALID_TIMECODE',
        'Cue must be inside the video and its end must follow its start.',
        'startMs',
      );
    }
  }
  if (node.type === 'annotation') {
    const g = node.data.geometry;
    if (
      g.shape === 'rectangle' &&
      (!g.width || !g.height || g.at[0] + g.width > 1 || g.at[1] + g.height > 1)
    ) {
      invalid('INVALID_GEOMETRY', 'Rectangle must have a positive area inside the image.', 'geometry');
    }
    if (g.shape === 'line' && g.from[0] === g.to[0] && g.from[1] === g.to[1])
      invalid('INVALID_GEOMETRY', 'Line endpoints must differ.', 'geometry');
  }
  if (node.type === 'chart') {
    const { kind, series } = node.data;
    if (
      kind === 'pie' &&
      (series.length > 1 || series.some((s) => s.points.some((p) => p.y !== null && p.y < 0)))
    ) {
      invalid('INVALID_CHART', 'Pie charts accept one series of nonnegative values.', 'series');
    }
    if (kind === 'scatter' && series.some((s) => s.points.some((p) => typeof p.x !== 'number'))) {
      invalid('INVALID_CHART', 'Scatter plots require numeric x values.', 'series');
    }
  }
  if (node.type === 'finding') checkReferences(doc, node, content);
}

export function validateDocument(doc: Document, exporting = false, { cacheInline = false } = {}) {
  if (nodeAt(doc, doc.root).type !== 'section')
    throw new ArtifactError('INVALID_TREE', 'The document root must be a section.');
  const content = inspectContent(cacheInline);
  const visited = new Set<string>();
  const pending: [string, DocNode | undefined][] = [[doc.root, undefined]];
  while (pending.length) {
    const [key, parent] = pending.pop()!;
    const node = nodeAt(doc, key);
    if (key !== node.id || visited.has(key))
      throw new ArtifactError('INVALID_TREE', 'Invalid ID, duplicate child or cycle.', { id: key });
    visited.add(key);
    if (parent) checkParent(parent, node.type);
    try {
      validateNode(doc, node, parent, exporting, content);
    } catch (error) {
      if (error instanceof ArtifactError)
        throw new ArtifactError(error.code, error.message, { id: node.id, ...error.details });
      throw error;
    }
    for (const child of node.children) pending.push([child, node]);
  }
  if (visited.size !== Object.keys(doc.nodes).length)
    throw new ArtifactError('INVALID_TREE', 'Some nodes are detached.');
  for (const [key, asset] of Object.entries(doc.assets)) {
    if (key !== asset.id || (asset.kind === 'video' && asset.durationMs === undefined)) {
      throw new ArtifactError('INVALID_ASSET', 'Asset ID or video duration is invalid.', { id: key });
    }
  }
  return content;
}

function checkParent(parent: DocNode, type: DocNode['type']) {
  if (!childrenOf[parent.type]?.includes(type)) {
    throw new ArtifactError('INVALID_PARENT', 'Parent does not accept this node type.', {
      parent: parent.id,
      type,
    });
  }
}

export function indexParents(doc: Document) {
  const parents = new Map<string, string>();
  for (const [id, node] of Object.entries(doc.nodes)) {
    // Keep the lookup order for batches that repair an inconsistent manifest.
    if (node.id !== id) return;
    for (const child of node.children) {
      if (parents.has(child)) return;
      parents.set(child, id);
    }
  }
  return parents;
}

function parentOf(doc: Document, id: string, parents?: Map<string, string>): DocNode {
  const key = parents?.get(id);
  if (key !== undefined) return nodeAt(doc, key);
  const parent = Object.values(doc.nodes).find((candidate) => candidate.children.includes(id));
  if (!parent) throw new ArtifactError('ROOT_NODE', 'Root cannot be removed or moved.', { id });
  return parent;
}

function attach(parent: DocNode, id: string, position: { before?: string; after?: string }) {
  const { before, after } = position;
  if (before && after) throw new ArtifactError('INVALID_POSITION', 'Select before or after.');
  if (!before && !after) parent.children.push(id);
  else {
    const index = parent.children.indexOf((before ?? after)!);
    if (index < 0)
      throw new ArtifactError('INVALID_POSITION', 'Position must refer to a sibling.', {
        parent: parent.id,
        before,
        after,
      });
    parent.children.splice(index + (after ? 1 : 0), 0, id);
  }
}

const blockedKeys = new Set(['constructor', 'prototype', '__proto__']);
export function fieldAt(data: unknown, path: string): unknown {
  let current = data;
  for (const key of path.split('.')) {
    if (blockedKeys.has(key) || !current || typeof current !== 'object' || !Object.hasOwn(current, key)) {
      throw new ArtifactError('UNKNOWN_FIELD', 'Field does not exist.', { field: path });
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function selectLines(text: string, [from, to]: [number, number]): string[] {
  const lines = text.split('\n');
  if (from > to || from < 1 || to > lines.length) {
    throw new ArtifactError('INVALID_RANGE', 'Range is outside the text.', { from, to, lines: lines.length });
  }
  return lines;
}

export function mutate(
  doc: Document,
  operation: Exclude<Operation, { op: 'import' }>,
  parents?: Map<string, string>,
) {
  if (operation.op === 'add') {
    const parentKey = operation.parent ?? doc.root;
    const parent = nodeAt(doc, parentKey);
    checkParent(parent, operation.type);
    const id = operation.id ?? crypto.randomUUID();
    if (Object.hasOwn(doc.nodes, id) || Object.hasOwn(doc.assets, id))
      throw new ArtifactError('DUPLICATE_ID', 'ID is already in use.', { id });
    doc.nodes[id] = validated(nodeSchema, {
      id,
      type: operation.type,
      data: operation.data,
      revision: 1,
      children: [],
    });
    attach(parent, id, operation);
    parents?.set(id, parentKey);
    parent.revision++;
    return { id, revision: 1 };
  }
  const node = nodeAt(doc, operation.id);
  if (node.revision !== operation.ifRevision) {
    throw new ArtifactError('REVISION_CONFLICT', 'Read the latest node revision and retry.', {
      id: node.id,
      expected: operation.ifRevision,
      actual: node.revision,
    });
  }
  if (operation.op === 'update') {
    if (operation.unset ? operation.value !== undefined || operation.lines : operation.value === undefined) {
      throw new ArtifactError('INVALID_ARGUMENT', 'Set a value or unset an optional field.', {
        id: node.id,
        field: operation.field,
      });
    }
    const data = structuredClone(node.data) as Record<string, unknown>;
    const keys = operation.field.split('.');
    const key = keys.pop()!;
    if (!key || blockedKeys.has(key))
      throw new ArtifactError('UNKNOWN_FIELD', 'Invalid field.', { field: operation.field });
    const target = keys.length ? fieldAt(data, keys.join('.')) : data;
    if (!target || typeof target !== 'object')
      throw new ArtifactError('UNKNOWN_FIELD', 'Field parent is not an object.');
    let value = operation.value;
    if (operation.lines) {
      const text = fieldAt(data, operation.field);
      if (typeof text !== 'string' || typeof value !== 'string')
        throw new ArtifactError('INVALID_RANGE', 'Line ranges apply to text only.');
      const [from, to] = operation.lines;
      const lines = selectLines(text, operation.lines);
      value = [...lines.slice(0, from - 1), value, ...lines.slice(to)].join('\n');
    }
    if (operation.unset) {
      if (Array.isArray(target))
        throw new ArtifactError('INVALID_ARGUMENT', 'Replace the array to remove entries.');
      delete (target as Record<string, unknown>)[key];
    } else (target as Record<string, unknown>)[key] = value;
    doc.nodes[node.id] = validated(nodeSchema, { ...node, data, revision: node.revision + 1 });
    return { id: node.id, revision: node.revision + 1 };
  }
  const parent = parentOf(doc, node.id, parents);
  parent.children.splice(parent.children.indexOf(node.id), 1);
  parent.revision++;
  if (operation.op === 'remove') {
    const pending = [node.id];
    while (pending.length) {
      const child = nodeAt(doc, pending.pop()!);
      pending.push(...child.children);
      delete doc.nodes[child.id];
      parents?.delete(child.id);
    }
    return { id: node.id, removed: true };
  }
  const destination = operation.parent ? nodeAt(doc, operation.parent) : parent;
  checkParent(destination, node.type);
  attach(destination, node.id, operation);
  parents?.set(node.id, operation.parent ?? parent.id);
  if (destination !== parent) destination.revision++;
  return { id: node.id, revision: ++node.revision };
}
