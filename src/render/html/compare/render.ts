import type { PreparedAsset } from '../../../media.ts';
import type { DocNode } from '../../../schema.ts';
import type { RenderContext } from '../../context.ts';
import { heading, nodeIdAttribute } from '../elements.ts';
import { imageCaption, imageFrame, renderImage } from '../image.ts';

type Compare = Extract<DocNode, { type: 'compare' }>;

export async function* renderComparison(context: RenderContext, node: Compare, depth: number) {
  const images = context.children(node).filter((item) => item.type === 'image');
  const assets = await Promise.all(images.map((image) => context.media(image, true)));
  const frames = images.map((image, index) => ({
    image,
    asset: assets[index]!,
    title: image.data.title ?? (index ? 'After' : 'Before'),
  }));
  const [before, after] = assets;
  const aspectRatio = (asset: PreparedAsset) => asset.width / asset.height;
  const slider =
    node.data.layout === 'slider' && Math.abs(aspectRatio(before!) / aspectRatio(after!) - 1) < 0.01;
  const tag = slider ? 'artifact-compare' : 'div';

  yield `<${tag} ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}<div class="compare-frames">`;
  if (slider) {
    for (const { image, asset } of frames) yield* imageFrame(context, image, asset);
    yield [
      '</div>',
      '<label data-compare-controls hidden>Comparison position ',
      '<input data-compare-slider type="range" min="0" max="100" value="50"></label>',
      '<div class="compare-frames">',
    ].join('');
    for (const { image, title } of frames) {
      yield `<figure ${nodeIdAttribute(image)}>${heading(title, depth + 1)}${imageCaption(context, image)}</figure>`;
    }
  } else {
    for (const { image, asset, title } of frames) {
      yield* renderImage(context, image, asset, depth + 1, title);
    }
  }
  yield `</div></${tag}>`;
}
