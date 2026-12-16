import { ArtifactError, validated } from './errors.ts';
import { fields, nodeType, type NodeType } from './schema.ts';

export const blockGuide = {
  artifact: 'Document title, language and sources. Use create for the root.',
  section: 'Titled report section or subsection. Required for top-level content.',
  row: 'Place related blocks side by side when space allows.',
  text: 'One paragraph of inline Markdown.',
  list: 'Simple bullet points or numbered items. Use steps for attached evidence.',
  item: 'One entry in a list.',
  checklist: 'Tasks with a saved completion state.',
  check: 'One task. Set --done for a completed task.',
  steps: 'Ordered instructions with optional evidence under each step.',
  step: 'One action with a title and optional nested blocks.',
  timeline: 'Events with explicit dates or times, in the supplied order.',
  event: 'A timestamped event in a timeline.',
  metric: 'One numeric result with an optional baseline and unit.',
  properties: 'Label and value pairs such as an environment summary.',
  table: 'Rectangular data for comparing and sorting individual values.',
  chart: 'Trends, distributions or proportions across numeric series.',
  callout: 'Emphasize a note, tip, success, warning or danger.',
  quote: 'Quoted text with optional attribution and citations.',
  details: 'Supplementary content in a collapsible panel.',
  tabs: 'Alternative views of related material.',
  tab: 'One titled panel within tabs.',
  code: 'Source snippet with optional line comments and highlighting.',
  diff: 'Unified patch with links to reviewed lines.',
  image: 'Screenshot or illustration. Use --source or a registered --asset.',
  annotation: 'Mark a point, rectangle or line on an image using fractional coordinates.',
  arrow: 'Point at a location in an image using --from and --to in fractional coordinates.',
  compare: 'Compare exactly two images side by side or with a slider.',
  gallery: 'Browse a sequence of captioned images.',
  video: 'Recording with optional time cues. Use --source or a registered --asset.',
  cue: 'Jump to a recorded moment or interval in a video.',
  mermaid: 'Diagram from Mermaid source.',
  findings: 'Review issues with severity, status and links to evidence.',
  finding: 'One issue with a description, recommendation and optional references.',
} satisfies Record<NodeType | 'arrow', string>;

export function addType(name: string) {
  const type = validated(nodeType, name === 'arrow' ? 'annotation' : name);
  if (type === 'artifact') throw new ArtifactError('INVALID_ARGUMENT', 'Use create for the document root.');
  return type;
}

export function inputField(type: NodeType) {
  if ('text' in fields[type].shape) return 'text';
  if (type === 'code' || type === 'mermaid') return 'source';
  if (type === 'diff') return 'patch';
  if (type === 'chart') return 'series';
}

// Parsing and contextual help share these rules. Direct properties come from
// the node schema. Only flags with special CLI syntax need explicit handling.
export function acceptsFlag(type: NodeType, key: string, arrow: boolean) {
  if (['id', 'parent', 'before', 'after', 'data'].includes(key)) return true;
  if (key === 'input') return !!inputField(type);
  if (key === 'source') return type === 'image' || type === 'video';
  if (type === 'cue' && (key === 'start' || key === 'end')) return true;
  if (type === 'annotation') {
    if (['kind', 'size', 'at'].includes(key)) return !arrow;
    if (['text', 'from', 'to', 'startMarker', 'endMarker', 'color', 'thickness', 'pattern'].includes(key))
      return true;
  }
  return Object.hasOwn(fields[type].shape, key);
}
