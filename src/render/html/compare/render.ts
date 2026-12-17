import { formatDifference, pixelDifference } from './difference.ts';
import type { PreparedAsset } from '../../../media.ts';
import { escape } from '../../../content.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { heading, nodeIdAttribute } from '../elements.ts';
import { imageCaption, imageFrame, renderImage } from '../image.ts';

type Compare = Extract<DocNode, { type: 'compare' }>;

export async function* renderComparison(context: RenderContext, node: Compare, depth: number) {
  const { labels } = context.locale;
  const imageDepth = node.data.title ? depth + 1 : depth;
  const images = context.children(node).filter((item) => item.type === 'image');
  const assets = await Promise.all(images.map((image) => context.media(image, true)));
  const frames = images.map((image, index) => ({
    image,
    asset: assets[index]!,
    annotations: context.annotations(image),
    title: image.data.title ?? (index ? labels.after : labels.before),
  }));
  const [before, after] = assets;
  const aspectRatio = (asset: PreparedAsset) => asset.width / asset.height;
  const slider =
    node.data.layout === 'slider' && Math.abs(aspectRatio(before!) / aspectRatio(after!) - 1) < 0.01;

  yield `<artifact-compare ${nodeIdAttribute(node)} class="block${slider ? ' is-slider' : ''}">${heading(node.data.title, depth)}`;
  if (slider) {
    const ratio = await pixelDifference(before!, after!);
    const { difference, differenceHint } = labels.controls;
    const hint = ratio === undefined ? '' : ` title="${escape(differenceHint)}"`;
    const percent = ratio === undefined ? '' : ` (${escape(formatDifference(ratio, context.locale.lang))})`;
    yield '<div class="compare-stage"><div class="compare-viewport"><div class="compare-images">';
    for (const { image, asset, annotations } of frames) yield* imageFrame(context, image, asset, annotations);
    yield [
      '</div>',
      `<label data-compare-controls>${escape(labels.comparisonPosition)} `,
      '<input data-compare-slider type="range" min="0" max="100" value="50"></label>',
      '</div></div>',
      `<label class="checkbox"${hint}><input type="checkbox" data-difference>${escape(difference)}${percent}</label>`,
      '<div class="row compare-frames compare-captions">',
    ].join('');
    for (const { image, title, annotations } of frames) {
      yield `<figure ${nodeIdAttribute(image)}>${heading(title, imageDepth)}${imageCaption(image, annotations)}</figure>`;
    }
  } else {
    yield '<div class="row compare-frames compare-images">';
    for (const { image, asset, title } of frames) {
      yield* renderImage(context, image, asset, imageDepth, title);
    }
  }
  yield '</div></artifact-compare>';
}
