import { escape, timecode } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { streamDataUrl } from '../data-url.ts';
import { heading, nodeIdAttribute, paragraph } from '../elements.ts';

type Video = Extract<DocNode, { type: 'video' }>;
type Cue = Extract<DocNode, { type: 'cue' }>;

function renderCue(cue: Cue) {
  const { startMs, endMs, description } = cue.data;
  const endAttribute = endMs === undefined ? '' : ` data-end="${endMs}"`;
  const endTime = endMs === undefined ? '' : `–${timecode(endMs)}`;
  const button = `<button type="button" disabled data-start="${startMs}"${endAttribute}>${timecode(startMs)}</button>`;
  return `<li ${nodeIdAttribute(cue)}>${button}${endTime} ${escape(description)}</li>`;
}

export async function* renderVideo(context: RenderContext, node: Video, depth: number) {
  const asset = await context.media(node);
  yield [
    `<artifact-video ${nodeIdAttribute(node)} class="block">`,
    heading(node.data.title, depth),
    '<video controls preload="metadata" playsinline src="',
  ].join('');
  yield* streamDataUrl(asset);
  yield `"></video>${paragraph(node.data.caption)}`;

  const cues = context
    .children(node)
    .filter((item) => item.type === 'cue')
    .sort((a, b) => a.data.startMs - b.data.startMs);
  if (cues.length) yield `<ol>${cues.map(renderCue).join('')}</ol>`;
  yield '</artifact-video>';
}
