import { escape } from '../../content.ts';
import type { PreparedAsset } from '../../media.ts';
import type { DocNode } from '../../schema.ts';
import { overlaySvg } from '../annotation.ts';
import type { Annotation } from '../annotation.ts';
import type { RenderContext } from '../context.ts';
import { mediaSource } from './data-url.ts';
import { heading, listRow, nodeIdAttribute, paragraph, reportList } from './elements.ts';

type Image = Extract<DocNode, { type: 'image' }>;

export function imageCaption(image: Image, annotations: Annotation[]) {
  const caption = paragraph(image.data.caption);
  if (!caption && !annotations.length) return '';

  const items = annotations
    .map((note, index) => listRow(note, escape(note.data.description), index + 1))
    .join('');
  const notes = items ? reportList('ol', items, 'annotation-list') : '';
  return `<figcaption>${caption}${notes}</figcaption>`;
}

export async function* imageFrame(
  context: RenderContext,
  image: Image,
  asset: PreparedAsset,
  annotations: Annotation[],
) {
  const { width, height } = asset;
  const alt = escape(image.data.alt);
  yield `<div class="image-content" data-frame="${image.id}"><img alt="${alt}" width="${width}" height="${height}" `;
  yield* mediaSource(context, image.id, asset);
  yield '>';
  if (annotations.length) yield overlaySvg(annotations, width, height);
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
  const annotations = context.annotations(image);
  yield* imageFrame(context, image, asset, annotations);
  yield `${imageCaption(image, annotations)}</figure>`;
}
