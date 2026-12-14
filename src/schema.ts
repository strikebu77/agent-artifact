import { z } from 'zod';

export const id = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/)
  .refine((value) => !['__proto__', 'constructor', 'prototype'].includes(value));
const label = z.string().trim().min(1);
const languageTag = label
  .transform((value, context) => {
    try {
      return Intl.getCanonicalLocales(value)[0]!;
    } catch {
      context.addIssue({ code: 'custom', message: 'Expected a language tag such as ru or pt-BR.' });
      return z.NEVER;
    }
  })
  .describe('Document language tag, e.g. ru or pt-BR. Defaults to en on export.');
const revision = z.int().positive();
const coordinate = z.number().min(0).max(1);
const point = z.tuple([coordinate, coordinate]);
const marker = z.enum(['none', 'dot', 'arrow']);
const timestamp = z.int().nonnegative();
const numericFormat = { unit: label.optional(), decimals: z.int().min(0).max(10).optional() };
const title = label.optional();

const geometry = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('rectangle'), at: point, width: coordinate, height: coordinate }),
  z.strictObject({ shape: z.literal('point'), at: point }),
  z.strictObject({
    shape: z.literal('line'),
    from: point,
    to: point,
    startMarker: marker.default('none'),
    endMarker: marker.default('none'),
  }),
]);

const linePosition = {
  line: z.int().positive(),
  side: z.enum(['before', 'after']).optional(),
  path: label.optional(),
};
const lineNotes = {
  comments: z.array(z.strictObject({ ...linePosition, text: label })).optional(),
  highlights: z.array(z.strictObject({ ...linePosition, endLine: z.int().positive().optional() })).optional(),
};
const citations = z.array(id).optional();
const source = z.strictObject({
  id,
  title: label,
  url: z
    .string()
    .regex(/^https?:\/\/[^\s<>]+$/i)
    .pipe(z.url()),
});
export const schemaVersion = 2;
export const fields = {
  artifact: z.strictObject({
    title: label,
    description: label.optional(),
    lang: languageTag.optional(),
    sources: z.array(source).optional(),
  }),
  section: z.strictObject({ title: label, description: label.optional() }),
  row: z.strictObject({}),
  metric: z.strictObject({
    title: label,
    value: z.number(),
    baseline: z.number().optional(),
    ...numericFormat,
  }),
  callout: z.strictObject({
    title,
    citations,
    kind: z.enum(['note', 'tip', 'success', 'warning', 'danger']).default('note'),
    text: label,
  }),
  properties: z.strictObject({ title, entries: z.array(z.strictObject({ label, value: label })).min(1) }),
  table: z.strictObject({
    title,
    columns: z
      .array(z.strictObject({ label, kind: z.enum(['text', 'number']).default('text'), ...numericFormat }))
      .min(1),
    rows: z.array(z.array(z.union([z.string(), z.number(), z.null()]))),
  }),
  details: z.strictObject({ title: label }),
  tab: z.strictObject({ title: label }),
  tabs: z.strictObject({ title }),
  checklist: z.strictObject({ title }),
  step: z.strictObject({ title: label, description: label.optional() }),
  steps: z.strictObject({ title }),
  event: z.strictObject({ time: label, title: label, description: label.optional() }),
  timeline: z.strictObject({ title }),
  quote: z.strictObject({ title, text: label, author: label.optional(), citations }),
  gallery: z.strictObject({ title }),
  text: z.strictObject({ title, text: label, citations }),
  list: z.strictObject({ title, ordered: z.boolean().default(false) }),
  check: z.strictObject({ text: label, done: z.boolean().default(false) }),
  item: z.strictObject({ text: label }),
  code: z.strictObject({
    ...lineNotes,
    title,
    source: z.string(),
    language: z
      .string()
      .regex(/^[\w.+-]+$/)
      .optional(),
    path: label.optional(),
    firstLine: z.int().positive().default(1),
  }),
  diff: z.strictObject({ ...lineNotes, title, patch: z.string().min(1) }),
  image: z.strictObject({ title, asset: id, alt: label, caption: label.optional() }),
  compare: z.strictObject({ title, layout: z.enum(['side-by-side', 'slider']).default('side-by-side') }),
  video: z.strictObject({ title, asset: id, caption: label.optional() }),
  cue: z.strictObject({ startMs: timestamp, endMs: timestamp.optional(), description: label }),
  annotation: z.strictObject({
    description: label,
    geometry,
    style: z
      .strictObject({
        color: z.enum(['blue', 'green', 'amber', 'red', 'white', 'black']).default('amber'),
        thickness: z.enum(['thin', 'normal', 'thick']).default('normal'),
        pattern: z.enum(['solid', 'dashed']).default('solid'),
      })
      .default({ color: 'amber', thickness: 'normal', pattern: 'solid' }),
  }),
  chart: z.strictObject({
    ...numericFormat,
    title: label,
    description: label,
    kind: z.enum(['bar', 'line', 'area', 'scatter', 'pie', 'donut']),
    thresholds: z.array(z.strictObject({ value: z.number(), label })).optional(),
    xLabel: label.optional(),
    yLabel: label.optional(),
    series: z.array(
      z.strictObject({
        name: label,
        points: z.array(z.strictObject({ x: z.union([z.number(), label]), y: z.number().nullable() })),
      }),
    ),
  }),
  mermaid: z.strictObject({ title, source: label, description: label.optional() }),
  findings: z.strictObject({ title }),
  finding: z.strictObject({
    title: label,
    description: label,
    recommendation: label.optional(),
    status: z.enum(['open', 'fixed', 'accepted', 'wontfix']).default('open'),
    severity: z.enum(['info', 'low', 'medium', 'high', 'critical']).optional(),
    references: z
      .array(
        z.strictObject({
          target: id,
          side: z.enum(['before', 'after']).optional(),
          path: label.optional(),
          line: z.int().positive().optional(),
        }),
      )
      .default([]),
  }),
};

export const types = Object.keys(fields) as (keyof typeof fields)[];
export const nodeType = z.enum(types);
export type NodeType = z.infer<typeof nodeType>;
type NodeShape = {
  [Type in NodeType]: {
    id: string;
    type: Type;
    revision: number;
    children: string[];
    data: z.infer<(typeof fields)[Type]>;
  };
}[NodeType];

export const nodeSchema = z
  .strictObject({
    id,
    type: nodeType,
    revision,
    children: z.array(id),
    data: z.record(z.string(), z.unknown()),
  })
  .transform((node, context) => {
    const data = fields[node.type].safeParse(node.data);
    if (!data.success) {
      for (const issue of data.error.issues) context.addIssue({ ...issue, path: ['data', ...issue.path] });
      return z.NEVER;
    }
    return { ...node, data: data.data } as NodeShape;
  });
export type DocNode = z.infer<typeof nodeSchema>;

export const assetSchema = z.strictObject({
  id,
  kind: z.enum(['image', 'video']),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  name: label,
  bytes: z.int().nonnegative(),
  width: z.int().positive(),
  height: z.int().positive(),
  durationMs: timestamp.optional(),
});
export type Asset = z.infer<typeof assetSchema>;

export const documentSchema = z.strictObject({
  schemaVersion: z.literal(schemaVersion),
  revision,
  root: id,
  nodes: z.record(id, nodeSchema),
  assets: z.record(id, assetSchema),
  removedRevisions: z.record(id, revision).optional(),
});
export type Document = z.infer<typeof documentSchema>;

const blocks = [
  'row',
  'metric',
  'callout',
  'properties',
  'table',
  'details',
  'tabs',
  'checklist',
  'steps',
  'timeline',
  'quote',
  'gallery',
  'text',
  'list',
  'code',
  'diff',
  'image',
  'compare',
  'video',
  'chart',
  'mermaid',
  'findings',
] as const;
export const childrenOf: Partial<Record<NodeType, readonly NodeType[]>> = {
  artifact: ['section'],
  section: ['section', ...blocks],
  tabs: ['tab'],
  timeline: ['event'],
  steps: ['step'],
  step: blocks,
  tab: blocks,
  details: blocks,
  row: ['text', 'quote', 'checklist', 'properties', 'callout', 'metric', 'list', 'image', 'video', 'chart'],
  list: ['item'],
  checklist: ['check'],
  gallery: ['image'],
  compare: ['image'],
  image: ['annotation'],
  video: ['cue'],
  findings: ['finding'],
};

const position = { after: id.optional(), before: id.optional() };
export const operationSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('add'),
    type: nodeType,
    id: id.optional(),
    parent: id.optional(),
    data: z.record(z.string(), z.unknown()),
    ...position,
  }),
  z.strictObject({
    op: z.literal('update'),
    id,
    ifRevision: revision,
    field: label,
    value: z.unknown().optional(),
    unset: z.literal(true).optional(),
    lines: z.tuple([revision, revision]).optional(),
  }),
  z.strictObject({ op: z.literal('move'), id, ifRevision: revision, parent: id.optional(), ...position }),
  z.strictObject({ op: z.literal('remove'), id, ifRevision: revision }),
  z.strictObject({ op: z.literal('import'), id: id.optional(), source: label }),
]);
export type Operation = z.infer<typeof operationSchema>;
