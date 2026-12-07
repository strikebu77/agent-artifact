import { escape } from '../../content.ts';
import type { PreparedAsset } from '../../media.ts';
import type { DocNode } from '../../schema.ts';
import { annotationShapes, overlaySvg } from '../annotation.ts';
import type { RenderContext } from '../context.ts';
import { streamDataUrl } from './data-url.ts';
import { heading, nodeIdAttribute, paragraph } from './elements.ts';

type Image = Extract<DocNode, { type: 'image' }>;

export function imageCaption(context: RenderContext, image: Image) {
  const annotations = context.children(image).filter((node) => node.type === 'annotation');
  const caption = paragraph(image.data.caption);
  if (!caption && !annotations.length) return '';

  const items = annotations
    .map((note) => `<li ${nodeIdAttribute(note)}>${escape(note.data.description)}</li>`)
    .join('');
  const notes = items ? `<ol class="annotation-list">${items}</ol>` : '';
  return `<figcaption>${caption}${notes}</figcaption>`;
}

export async function* imageFrame(context: RenderContext, image: Image, asset: PreparedAsset) {
  const { width, height } = asset;
  const alt = escape(image.data.alt);
  yield `<div class="image-content"><img alt="${alt}" width="${width}" height="${height}" src="`;
  yield* streamDataUrl(asset);
  yield '">';
  const annotations = context.children(image).filter((node) => node.type === 'annotation');
  if (annotations.length) yield overlaySvg(annotationShapes(annotations, width, height), width, height);
  yield '</div>';
}

export async function* renderImage(
  context: RenderContext,
  image: Image,
  asset: PreparedAsset,
  depth: number,
  title = image.data.title,
) {
  yield `<figure ${nodeIdAttribute(image)}>${heading(title, depth)}`;
  yield* imageFrame(context, image, asset);
  yield `${imageCaption(context, image)}</figure>`;
}
