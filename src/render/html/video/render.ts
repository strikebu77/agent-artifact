import { escape, timecode } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { streamDataUrl } from '../data-url.ts';
import { heading, nodeIdAttribute, reportList } from '../elements.ts';

type Video = Extract<DocNode, { type: 'video' }>;
type Cue = Extract<DocNode, { type: 'cue' }>;

function renderCue(cue: Cue) {
  const { startMs, endMs, description } = cue.data;
  const endAttribute = endMs === undefined ? '' : ` data-end="${endMs}"`;
  const label = endMs === undefined ? timecode(startMs) : `${timecode(startMs)}–${timecode(endMs)}`;
  return (
    `<li ${nodeIdAttribute(cue)}><button type="button" class="report-list-row" disabled data-start="${startMs}"${endAttribute}>` +
    `<span class="report-list-label">${label}</span> <span>${escape(description)}</span></button></li>`
  );
}

export async function* renderVideo(context: RenderContext, node: Video, depth: number) {
  const asset = await context.media(node);
  yield [
    `<artifact-video ${nodeIdAttribute(node)} class="block">`,
    heading(node.data.title, depth),
    '<video controls preload="metadata" playsinline src="',
  ].join('');
  yield* streamDataUrl(asset);
  yield '"></video>';
  if (node.data.caption) yield `<p class="media-caption">${escape(node.data.caption)}</p>`;

  const cues = context.cues(node);
  if (cues.length) yield reportList('ol', cues.map(renderCue).join(''), 'video-cues');
  yield '</artifact-video>';
}
