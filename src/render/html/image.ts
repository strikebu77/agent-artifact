import { escape } from '../../content.ts';
import type { PreparedAsset } from '../../media.ts';
import type { DocNode } from '../../schema.ts';
import { annotationShapes, overlaySvg } from '../annotation.ts';
import type { Annotation } from '../annotation.ts';
import { streamDataUrl } from './data-url.ts';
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

export async function* imageFrame(image: Image, asset: PreparedAsset, annotations: Annotation[]) {
  const { width, height } = asset;
  const alt = escape(image.data.alt);
  yield `<div class="image-content" data-frame="${image.id}"><img alt="${alt}" width="${width}" height="${height}" src="`;
  yield* streamDataUrl(asset);
  yield '">';
  if (annotations.length) yield overlaySvg(annotationShapes(annotations, width, height), width, height);
  yield '</div>';
}

export async function* renderImage(
  image: Image,
  asset: PreparedAsset,
  annotations: Annotation[],
  depth: number,
  title = image.data.title,
) {
  yield `<figure ${nodeIdAttribute(image)}>${heading(title, depth)}`;
  yield* imageFrame(image, asset, annotations);
  yield `${imageCaption(image, annotations)}</figure>`;
}
