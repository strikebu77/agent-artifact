import { childrenOf, fields, schemaVersion, nodeSchema } from './schema.ts';
import type { Asset, DocNode, Document, Operation } from './schema.ts';
import { ArtifactError, validated } from './errors.ts';
import { codeAnchor, diffAnchor, inline, nodeAnchor, patchFiles } from './content.ts';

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

export function newDocument(title: string, description?: string, lang?: string): Document {
  return {
    schemaVersion,
    revision: 1,
    root: 'root',
    assets: {},
    nodes: {
      root: {
        id: 'root',
        type: 'artifact',
        revision: 1,
        children: [],
        data: validated(fields.artifact, { title, description, lang }),
      },
    },
  };
}

function inspectContent(cacheInline: boolean) {
  const patches = new Map<DocNode, ReturnType<typeof patchFiles>>();
  const codeLines = new Map<DocNode, number>();
  const rendered = cacheInline ? new Map<string, string>() : undefined;
  return {
    lineAnchors: new Map<string, Set<string>>(),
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
    inline(text: string, onLink?: (href: string) => void) {
      const cached = rendered?.get(text);
      if (cached !== undefined && !onLink) return cached;
      const html = inline(text, onLink);
      rendered?.set(text, html);
      return html;
    },
  };
}

type Content = ReturnType<typeof inspectContent>;
type IssueReporter = (issue: ArtifactError) => void;
type Finding = Extract<DocNode, { type: 'finding' }>;
type Reference = Finding['data']['references'][number];
type PatchFile = ReturnType<Content['patch']>[number];

function fail(issue: ArtifactError): never {
  throw issue;
}

export function checkUniqueId(doc: Document, id: string, report: IssueReporter = fail) {
  if (Object.hasOwn(doc.nodes, id) && Object.hasOwn(doc.assets, id))
    report(new ArtifactError('DUPLICATE_ID', 'A node and an asset share the same ID.', { id }));
}

function hasCodeLine(content: Content, node: Extract<DocNode, { type: 'code' }>, line: number) {
  return line >= node.data.firstLine && line < node.data.firstLine + content.lineCount(node);
}

function hasDiffLine(file: PatchFile, side: 'before' | 'after', line: number) {
  return file.hunks.some((hunk) => {
    const start = side === 'before' ? hunk.oldStart : hunk.newStart;
    const count = side === 'before' ? hunk.oldLines : hunk.newLines;
    return line >= start && line < start + count;
  });
}

function checkReference(doc: Document, node: DocNode, reference: Reference, content: Content) {
  const target = nodeAt(doc, reference.target);
  const { line, side, path } = reference;
  if (line === undefined) {
    if (path || side)
      throw new ArtifactError('INVALID_REFERENCE', 'A diff path or side requires a line number.', {
        id: node.id,
        ...reference,
      });
    return;
  }
  if (target.type === 'code' && !side && !path && hasCodeLine(content, target, line)) return;
  if (target.type === 'diff' && side) {
    const files = content.patch(target);
    if (
      files.some((file) => (path ? file[side] === path : files.length === 1) && hasDiffLine(file, side, line))
    )
      return;
  }
  throw new ArtifactError(
    'INVALID_REFERENCE',
    'Referenced line is absent. Use the diff side and path for a multi-file patch.',
    { id: node.id, ...reference },
  );
}

function checkReferences(doc: Document, node: Finding, content: Content, onIssue?: IssueReporter) {
  for (const [index, reference] of node.data.references.entries()) {
    try {
      checkReference(doc, node, reference, content);
    } catch (error) {
      if (!onIssue || !(error instanceof ArtifactError)) throw error;
      onIssue(
        new ArtifactError(error.code, error.message, {
          ...error.details,
          id: node.id,
          field: 'references',
          index,
          ...reference,
        }),
      );
    }
  }
}

function hasFragment(doc: Document, content: Content, fragment: string, kind: string, id: string) {
  if (!Object.hasOwn(doc.nodes, id)) return false;
  const target = doc.nodes[id]!;
  if (kind === 'node') return fragment === nodeAnchor(target.id);
  const [, , sideOrLine, , lineText] = fragment.split(':');
  if (kind === 'code' && target.type === 'code') {
    const line = Number(sideOrLine);
    return fragment === codeAnchor(target.id, line) && hasCodeLine(content, target, line);
  }
  if (kind === 'diff' && target.type === 'diff' && (sideOrLine === 'before' || sideOrLine === 'after')) {
    const line = Number(lineText);
    try {
      return content
        .patch(target)
        .some(
          (file) =>
            fragment === diffAnchor(target.id, sideOrLine, file[sideOrLine] ?? '', line) &&
            hasDiffLine(file, sideOrLine, line),
        );
    } catch (error) {
      if (!(error instanceof ArtifactError) || error.code !== 'INVALID_DIFF') throw error;
      return false;
    }
  }
  return false;
}

function checkInlineLink(
  doc: Document,
  content: Content,
  href: string,
  node: DocNode,
  field: string,
  onIssue: IssueReporter,
) {
  if (!href.startsWith('#')) return;
  let fragment = href.slice(1);
  try {
    fragment = decodeURIComponent(fragment);
  } catch {
    // Keep malformed escapes so reserved links still receive a diagnostic.
  }
  if (!fragment.includes(':')) return;
  const [kind, id] = fragment.split(':');
  if (kind !== 'node' && kind !== 'code' && kind !== 'diff') return;
  if (!id || !hasFragment(doc, content, fragment, kind, id)) {
    onIssue(
      new ArtifactError('INVALID_LINK_TARGET', 'Internal link target does not exist.', {
        id: node.id,
        field,
        href,
      }),
    );
  } else if (kind !== 'node') {
    const anchors = content.lineAnchors.get(id) ?? new Set<string>();
    anchors.add(fragment);
    content.lineAnchors.set(id, anchors);
  }
}

function validateNode(
  doc: Document,
  node: DocNode,
  parent: DocNode | undefined,
  exporting: boolean,
  content: Content,
  onIssue?: IssueReporter,
) {
  const invalid = (code: string, message: string, field?: string): never => {
    throw new ArtifactError(code, message, { id: node.id, ...(field ? { field } : {}) });
  };
  const checkInline = (text: string, field: string) => {
    content.inline(text, onIssue && ((href) => checkInlineLink(doc, content, href, node, field, onIssue)));
  };
  if (
    node.type === 'quote' ||
    node.type === 'callout' ||
    node.type === 'text' ||
    node.type === 'check' ||
    node.type === 'item'
  )
    checkInline(node.data.text, 'text');
  if ((node.type === 'section' || node.type === 'artifact' || node.type === 'step') && node.data.description)
    checkInline(node.data.description, 'description');
  if (node.type === 'artifact' && node.data.sources) {
    const ids = node.data.sources.map((s) => s.id);
    if (new Set(ids).size !== ids.length) invalid('DUPLICATE_ID', 'Source IDs must be unique.', 'sources');
  }
  if (exporting && 'citations' in node.data && node.data.citations) {
    const root = doc.nodes[doc.root];
    if (
      root?.type === 'artifact' &&
      node.data.citations.some((id) => !root.data.sources?.some((s) => s.id === id))
    )
      invalid('INVALID_REFERENCE', 'Unknown source ID.', 'citations');
  }
  if (node.type === 'diff') content.patch(node);
  if (node.type === 'diff' || node.type === 'code') {
    for (const comment of node.data.comments ?? [])
      checkReference(doc, node, { ...comment, target: node.id }, content);
    for (const range of node.data.highlights ?? []) {
      checkReference(doc, node, { ...range, target: node.id }, content);
      if (range.endLine !== undefined) {
        if (range.endLine < range.line)
          invalid('INVALID_RANGE', 'Highlights must end at or after their start.', 'highlights');
        checkReference(doc, node, { ...range, target: node.id, line: range.endLine }, content);
      }
    }
  }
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
  if (node.type === 'table') {
    const { columns, rows } = node.data;
    for (const [index, row] of rows.entries()) {
      if (
        row.length !== columns.length ||
        row.some(
          (cell, i) => cell !== null && typeof cell !== (columns[i]!.kind === 'number' ? 'number' : 'string'),
        )
      )
        invalid('INVALID_TABLE', 'Cells must match column types and count.', 'rows.' + index);
    }
  }
  if (node.type === 'chart') {
    const { kind, series } = node.data;
    if (
      (kind === 'pie' || kind === 'donut') &&
      (series.length > 1 || series.some((s) => s.points.some((p) => p.y !== null && p.y < 0)))
    ) {
      invalid('INVALID_CHART', 'Pie charts accept one series of nonnegative values.', 'series');
    }
    if ((kind === 'pie' || kind === 'donut') && node.data.thresholds?.length)
      invalid('INVALID_CHART', 'Pie charts have no threshold axis.', 'thresholds');
    if (kind === 'scatter' && series.some((s) => s.points.some((p) => typeof p.x !== 'number'))) {
      invalid('INVALID_CHART', 'Scatter plots require numeric x values.', 'series');
    }
  }
  if (node.type === 'finding') checkReferences(doc, node, content, onIssue);
}

export function validateDocument(
  doc: Document,
  exporting = false,
  { cacheInline = false, onIssue }: { cacheInline?: boolean; onIssue?: IssueReporter } = {},
) {
  const report = onIssue ?? fail;
  const root = Object.hasOwn(doc.nodes, doc.root) ? doc.nodes[doc.root] : undefined;
  if (!root) report(new ArtifactError('NODE_NOT_FOUND', 'Node does not exist.', { id: doc.root }));
  else if (root.type !== 'artifact')
    report(
      new ArtifactError(
        'INVALID_TREE',
        'The document root must be an artifact.',
        onIssue && { id: doc.root },
      ),
    );
  const content = inspectContent(cacheInline);
  const visited = new Set<string>();
  const pending: [string, DocNode | undefined][] = root ? [[doc.root, undefined]] : [];
  while (pending.length) {
    const [key, parent] = pending.pop()!;
    const node = Object.hasOwn(doc.nodes, key) ? doc.nodes[key] : undefined;
    if (!node) {
      report(
        new ArtifactError('NODE_NOT_FOUND', 'Node does not exist.', {
          id: key,
          ...(onIssue && { parent: parent?.id }),
        }),
      );
      continue;
    }
    if (visited.has(key)) {
      report(new ArtifactError('INVALID_TREE', 'Invalid ID, duplicate child or cycle.', { id: key }));
      continue;
    }
    if (key !== node.id)
      report(new ArtifactError('INVALID_TREE', 'Invalid ID, duplicate child or cycle.', { id: key }));
    visited.add(key);
    if (parent) {
      try {
        checkParent(parent, node.type);
      } catch (error) {
        if (!(error instanceof ArtifactError)) throw error;
        report(error);
      }
    }
    try {
      validateNode(doc, node, parent, exporting, content, exporting ? report : onIssue);
    } catch (error) {
      if (!(error instanceof ArtifactError)) throw error;
      report(new ArtifactError(error.code, error.message, { id: node.id, ...error.details }));
    }
    for (const child of node.children) pending.push([child, node]);
  }
  if (visited.size !== Object.keys(doc.nodes).length)
    report(
      new ArtifactError(
        'INVALID_TREE',
        'Some nodes are detached.',
        onIssue && {
          nodes: Object.keys(doc.nodes).filter((id) => !visited.has(id)),
        },
      ),
    );
  for (const [key, asset] of Object.entries(doc.assets)) {
    checkUniqueId(doc, key, report);
    if (key !== asset.id || (asset.kind === 'video' && asset.durationMs === undefined)) {
      report(new ArtifactError('INVALID_ASSET', 'Asset ID or video duration is invalid.', { id: key }));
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

export function lineOffsets(text: string, [from, to]: [number, number]): [number, number] {
  const valid = from >= 1 && from <= to;
  let start = 0;
  let lines = 1;
  for (let lf = text.indexOf('\n'); lf >= 0; lf = text.indexOf('\n', lf + 1)) {
    // Exclude the last line's delimiter while preserving every delimiter inside the range.
    if (valid && lines === to) return [start, text[lf - 1] === '\r' ? lf - 1 : lf];
    lines++;
    if (lines === from) start = lf + 1;
  }
  if (valid && lines === to) return [start, text.length];
  throw new ArtifactError('INVALID_RANGE', 'Range is outside the text.', { from, to, lines });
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
    const removed = doc.removedRevisions;
    const revision = removed && Object.hasOwn(removed, id) ? removed[id]! + 1 : 1;
    doc.nodes[id] = validated(nodeSchema, {
      id,
      type: operation.type,
      data: operation.data,
      revision,
      children: [],
    });
    if (removed) delete removed[id];
    attach(parent, id, operation);
    parents?.set(id, parentKey);
    parent.revision++;
    return { id, revision };
  }
  checkUniqueId(doc, operation.id);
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
    if (Array.isArray(target) && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > target.length))
      throw new ArtifactError('UNKNOWN_FIELD', 'Use an existing array index or the next index to append.', {
        field: operation.field,
      });
    let value = operation.value;
    if (operation.lines) {
      const text = fieldAt(data, operation.field);
      if (typeof text !== 'string' || typeof value !== 'string')
        throw new ArtifactError('INVALID_RANGE', 'Line ranges apply to text only.');
      const [start, end] = lineOffsets(text, operation.lines);
      value = text.slice(0, start) + value + text.slice(end);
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
    // Keep the high-water mark for each ID in the portable manifest, including descendants.
    const removed = (doc.removedRevisions ??= {});
    const pending = [node.id];
    while (pending.length) {
      const child = nodeAt(doc, pending.pop()!);
      checkUniqueId(doc, child.id);
      pending.push(...child.children);
      removed[child.id] = child.revision;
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
