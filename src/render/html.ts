import style from './style.css' with { type: 'text' };
import client from './client.js' with { type: 'text' };
import mermaid from '../../node_modules/mermaid/dist/mermaid.min.js' with { type: 'text' };
import { codeAnchor, diffAnchor, escape, timecode } from '../content.ts';
import type { DocNode } from '../schema.ts';
import type { PreparedAsset } from '../media.ts';
import { annotationShapes, overlaySvg } from './annotation.ts';
import { chartSvg } from './chart.ts';
import { referenceLink } from './shared.ts';
import type { RenderContext } from './shared.ts';

const attrs = (node: DocNode) => `id="node:${node.id}"`;
const head = (title: string | undefined, depth: number) => {
  const level = Math.min(6, depth);
  return title ? `<h${level}>${escape(title)}</h${level}>` : '';
};
const paragraph = (text?: string) => (text ? `<p>${escape(text)}</p>` : '');
const script = (text: string) => text.replace(/<\/script/gi, '<\\/script');
const json = (value: string) => JSON.stringify(value).replaceAll('<', '\\u003c');

async function* embedded(asset: PreparedAsset) {
  let remainder = Buffer.alloc(0);
  yield `data:${asset.mime};base64,`;
  for await (const chunk of Bun.file(asset.path).stream()) {
    const bytes = remainder.length
      ? Buffer.concat([remainder, chunk])
      : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const length = bytes.length - (bytes.length % 3);
    yield bytes.subarray(0, length).toString('base64');
    remainder = Buffer.from(bytes.subarray(length));
  }
  if (remainder.length) yield remainder.toString('base64');
}

type Image = Extract<DocNode, { type: 'image' }>;
function notes(context: RenderContext, image: Image) {
  const entries = context.children(image).filter((node) => node.type === 'annotation');
  const descriptions = entries.length
    ? `<ol class="annotation-list">${entries.map((note) => `<li ${attrs(note)}>${escape(note.data.description)}</li>`).join('')}</ol>`
    : '';
  return image.data.caption || descriptions
    ? `<figcaption>${paragraph(image.data.caption)}${descriptions}</figcaption>`
    : '';
}

async function* frame(context: RenderContext, image: Image, asset: PreparedAsset) {
  yield `<div class="image-content"><img alt="${escape(image.data.alt)}" width="${asset.width}" height="${asset.height}" src="`;
  yield* embedded(asset);
  yield '">';
  const items = context.children(image).filter((node) => node.type === 'annotation');
  if (items.length)
    yield overlaySvg(annotationShapes(items, asset.width, asset.height), asset.width, asset.height);
  yield '</div>';
}

async function* figure(
  context: RenderContext,
  image: Image,
  asset: PreparedAsset,
  depth: number,
  title = image.data.title,
) {
  yield `<figure ${attrs(image)}>${head(title, depth)}`;
  yield* frame(context, image, asset);
  yield `${notes(context, image)}</figure>`;
}

function renderDiff(context: RenderContext, node: Extract<DocNode, { type: 'diff' }>) {
  return context.content
    .patch(node)
    .map((file) => {
      const names = [file.before, file.after].filter((path) => path && path !== '/dev/null');
      const title = [...new Set(names)].join(' → ') || 'Patch';
      const hunks = file.hunks
        .map((hunk) => {
          let before = hunk.oldStart;
          let after = hunk.newStart;
          const lines = hunk.lines
            .map((value) => {
              const prefix = value[0] ?? ' ';
              const source = prefix !== '+' && prefix !== '\\' ? before++ : undefined;
              const target = prefix !== '-' && prefix !== '\\' ? after++ : undefined;
              const style = prefix === '+' ? 'diff-add' : prefix === '-' ? 'diff-remove' : '';
              const left =
                source === undefined
                  ? ''
                  : ` id="${diffAnchor(node.id, 'before', file.before ?? '', source)}"`;
              const right =
                target === undefined ? '' : ` id="${diffAnchor(node.id, 'after', file.after ?? '', target)}"`;
              return `<span class="source-line ${style}"><span class="line-number"${left}>${source ?? ''}</span><span class="line-number"${right}>${target ?? ''}</span>${escape(value)}</span>`;
            })
            .join('');
          return `<span class="source-line diff-head">@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@</span>${lines}`;
        })
        .join('');
      return `<article><h4>${escape(title)} <small>(${file.status})</small></h4>${hunks ? `<pre><code>${hunks}</code></pre>` : ''}</article>`;
    })
    .join('');
}

export async function* htmlNode(
  context: RenderContext,
  node: DocNode,
  depth: number,
): AsyncGenerator<string> {
  const title = 'title' in node.data ? node.data.title : undefined;
  const heading = head(title, depth);
  switch (node.type) {
    case 'section': {
      const tag = node.id === context.doc.root ? 'main' : 'section';
      yield `<${tag} ${attrs(node)}>${heading}`;
      if (node.data.description) yield `<p>${context.content.inline(node.data.description)}</p>`;
      for (const child of context.children(node)) yield* htmlNode(context, child, depth + 1);
      yield `</${tag}>`;
      break;
    }
    case 'row':
      yield `<div ${attrs(node)} class="row"${node.data.columns ? ` style="--column-width:max(205px, calc((100% - ${(node.data.columns - 1) * 0.75}rem) / ${node.data.columns}))"` : ''}>`;
      for (const child of context.children(node)) yield* htmlNode(context, child, depth);
      yield '</div>';
      break;
    case 'text':
      yield `<div ${attrs(node)}>${heading}<p>${context.content.inline(node.data.text)}</p></div>`;
      break;
    case 'list': {
      const tag = node.data.ordered ? 'ol' : 'ul';
      yield `<div ${attrs(node)}>${heading}<${tag}>${context
        .children(node)
        .map((item) =>
          item.type === 'item' ? `<li ${attrs(item)}>${context.content.inline(item.data.text)}</li>` : '',
        )
        .join('')}</${tag}></div>`;
      break;
    }
    case 'image': {
      yield* figure(context, node, await context.media(node), depth);
      break;
    }
    case 'compare': {
      const images = context.children(node).filter((item) => item.type === 'image');
      const assets = await Promise.all(images.map((image) => context.media(image, true)));
      const first = assets[0]!;
      const second = assets[1]!;
      const slider =
        node.data.layout === 'slider' &&
        Math.abs(first.width / first.height / (second.width / second.height) - 1) < 0.01;
      if (!slider) {
        yield `<div ${attrs(node)} class="block">${heading}<div class="compare-frames">`;
        for (const [index, image] of images.entries()) {
          yield* figure(
            context,
            image,
            assets[index]!,
            depth + 1,
            image.data.title ?? (index ? 'After' : 'Before'),
          );
        }
        yield '</div></div>';
        break;
      }
      yield `<artifact-compare ${attrs(node)} class="block">${heading}<div class="compare-frames">`;
      for (const [index, image] of images.entries()) yield* frame(context, image, assets[index]!);
      yield '</div><label hidden>Comparison position <input type="range" min="0" max="100" value="50"></label><div class="compare-frames">';
      for (const [index, image] of images.entries())
        yield `<figure ${attrs(image)}>${head(image.data.title ?? (index ? 'After' : 'Before'), depth + 1)}${notes(context, image)}</figure>`;
      yield '</div></artifact-compare>';
      break;
    }
    case 'video': {
      const asset = await context.media(node);
      yield `<artifact-video ${attrs(node)} class="block">${heading}<video controls preload="metadata" playsinline src="`;
      yield* embedded(asset);
      yield `"></video>${paragraph(node.data.caption)}`;
      const cues = context
        .children(node)
        .filter((item) => item.type === 'cue')
        .sort((a, b) => a.data.startMs - b.data.startMs);
      if (cues.length)
        yield `<ol>${cues.map((cue) => `<li ${attrs(cue)}><button type="button" disabled data-start="${cue.data.startMs}"${cue.data.endMs === undefined ? '' : ` data-end="${cue.data.endMs}"`}>${timecode(cue.data.startMs)}</button>${cue.data.endMs === undefined ? '' : `–${timecode(cue.data.endMs)}`} ${escape(cue.data.description)}</li>`).join('')}</ol>`;
      yield '</artifact-video>';
      break;
    }
    case 'code': {
      const lines = node.data.source
        .split('\n')
        .map((line, index) => {
          const number = node.data.firstLine + index;
          return `<span id="${codeAnchor(node.id, number)}" class="source-line"><span class="line-number" aria-hidden="true">${number}</span>${escape(line)}</span>`;
        })
        .join('');
      yield `<artifact-code ${attrs(node)} class="block">${heading}${paragraph(node.data.path)}<button type="button" hidden>Copy code</button><pre><code>${lines}</code></pre><script type="application/json">${json(node.data.source)}</script></artifact-code>`;
      break;
    }
    case 'diff':
      yield `<div ${attrs(node)} class="block">${heading}${renderDiff(context, node)}</div>`;
      break;
    case 'chart': {
      const rows = node.data.series
        .flatMap((series) =>
          series.points.map(
            (point) =>
              `<tr><td>${escape(series.name)}</td><td>${escape(String(point.x))}</td><td>${point.y === null ? '—' : escape(String(point.y))}</td></tr>`,
          ),
        )
        .join('');
      yield `<figure ${attrs(node)}>${heading}${chartSvg(node.data)}<figcaption>${escape(node.data.description)}</figcaption>${rows ? `<details><summary>Data</summary><div class="scroll"><table><thead><tr><th>Series</th><th>${escape(node.data.xLabel ?? 'X')}</th><th>${escape(node.data.yLabel ?? 'Y')}</th></tr></thead><tbody>${rows}</tbody></table></div></details>` : ''}</figure>`;
      break;
    }
    case 'mermaid':
      yield `<artifact-mermaid ${attrs(node)} class="block">${heading}<div data-diagram></div><p data-error aria-live="polite"></p><pre>${escape(node.data.source)}</pre>${paragraph(node.data.description)}</artifact-mermaid>`;
      break;
    case 'findings':
      yield `<div ${attrs(node)} class="block">${heading}${node.children.length ? '<ol>' : '<p>No findings.</p>'}`;
      for (const finding of context.children(node)) yield* htmlNode(context, finding, depth + 1);
      yield `${node.children.length ? '</ol>' : ''}</div>`;
      break;
    case 'finding': {
      const links = node.data.references.map((reference) => referenceLink(context, reference));
      yield `<li ${attrs(node)}>${heading}${paragraph(node.data.severity)}${paragraph(node.data.description)}${paragraph(node.data.recommendation)}${links.length ? `<ul>${links.map(({ anchor, label }) => `<li><a href="#${escape(anchor)}">${escape(label)}</a></li>`).join('')}</ul>` : ''}</li>`;
      break;
    }
  }
}

export async function* html(context: RenderContext) {
  const root = context.doc.nodes[context.doc.root]!;
  const title = root.type === 'section' ? root.data.title : 'Artifact';
  const hasMermaid = Object.values(context.doc.nodes).some((node) => node.type === 'mermaid');
  yield `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>${escape(title)}</title><style>${style}</style></head><body>`;
  yield* htmlNode(context, root, 1);
  if (hasMermaid) yield `<script>${script(mermaid)}</script>`;
  yield `<script>${script(client)}</script></body></html>\n`;
}
