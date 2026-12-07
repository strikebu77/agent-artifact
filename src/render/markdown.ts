import { copyFile, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { markdownCode, timecode } from '../content.ts';
import { cachePath, mediaCommand } from '../media.ts';
import type { PreparedAsset } from '../media.ts';
import type { DocNode } from '../schema.ts';
import { atomicFile } from '../store.ts';
import { annotationShapes, rasterOverlay } from './annotation.ts';
import { chartSvg } from './chart-svg.ts';
import type { RenderContext } from './context.ts';
import { referenceLink } from './references.ts';

const plain = (value: string) =>
  value.replace(/\s*\r?\n\s*/g, ' ').replace(/[\\`*_{}\[\]<>#!|~&=+.\-]/g, '\\$&');
const heading = (title: string | undefined, depth: number) =>
  title ? `${'#'.repeat(Math.min(6, depth))} ${plain(title)}\n\n` : '';
const anchor = (id: string) => `<a id="node:${id}"></a>\n\n`;
const paragraph = (value?: string) => (value ? `${plain(value)}\n\n` : '');
type MarkdownContext = RenderContext & { directory: string; files: Set<string> };

async function annotatedImage(
  root: string,
  asset: PreparedAsset,
  annotations: Extract<DocNode, { type: 'annotation' }>[],
  path: string,
) {
  const { width, height } = asset;
  const digest = new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify([
        basename(asset.path),
        width,
        height,
        annotations.map(({ data }) => [data.geometry, data.style]),
      ]),
    )
    .digest('hex');
  const cached = join(cachePath(root), `v1-annotated-${digest}.webp`);
  try {
    await copyFile(cached, path);
    return;
  } catch (error) {
    if (!['ENOENT', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
  const overlay = rasterOverlay(annotationShapes(annotations, width, height), width, height);
  const png = `${path}.png`;
  try {
    await mediaCommand(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        asset.path,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${width}x${height}`,
        '-i',
        'pipe:0',
        '-filter_complex',
        '[0:v][1:v]overlay=format=rgb',
        '-frames:v',
        '1',
        png,
      ],
      overlay,
    );
    await Bun.file(png).image().webp({ lossless: true }).write(path);
  } finally {
    await rm(png, { force: true });
  }
  // The staged image can still be exported if the persistent cache is unwritable.
  await atomicFile(cached, (temporary) => copyFile(path, temporary)).catch(() => {});
}

async function media(
  context: MarkdownContext,
  node: Extract<DocNode, { type: 'image' | 'video' }>,
  lossless = false,
) {
  const asset = await context.media(node, lossless);
  const annotations = context.children(node).filter((child) => child.type === 'annotation');
  const digest = new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([basename(asset.path), annotations]))
    .digest('hex');
  const relative = `assets/${digest}.${asset.extension}`;
  if (context.files.has(relative)) return relative;
  const path = join(context.directory, relative);
  if (annotations.length) await annotatedImage(context.root, asset, annotations, path);
  else await copyFile(asset.path, path);
  context.files.add(relative);
  return relative;
}

export async function* markdown(
  context: MarkdownContext,
  node: DocNode,
  depth: number,
  comparisonSide?: string,
): AsyncGenerator<string> {
  const title = ('title' in node.data ? node.data.title : undefined) ?? comparisonSide;
  yield anchor(node.id);
  yield heading(title, depth);
  switch (node.type) {
    case 'section':
      if (node.data.description) yield `${node.data.description}\n\n`;
      for (const child of context.children(node)) yield* markdown(context, child, depth + 1);
      break;
    case 'row':
      for (const child of context.children(node)) yield* markdown(context, child, depth);
      break;
    case 'compare':
      for (const [index, image] of context.children(node).entries())
        yield* markdown(context, image, depth + 1, index ? 'After' : 'Before');
      break;
    case 'text':
      yield `${node.data.text}\n\n`;
      break;
    case 'list': {
      const items = context.children(node).filter((item) => item.type === 'item');
      for (const [index, item] of items.entries()) {
        const prefix = node.data.ordered ? `${index + 1}. ` : '- ';
        yield `${prefix}<a id="node:${item.id}"></a>${item.data.text.replaceAll('\n', `\n${' '.repeat(prefix.length)}`)}\n`;
      }
      yield '\n';
      break;
    }
    case 'image': {
      yield `![${plain(node.data.alt)}](${await media(context, node, comparisonSide !== undefined)})\n\n${paragraph(node.data.caption)}`;
      const annotations = context.children(node).filter((child) => child.type === 'annotation');
      for (const [index, entry] of annotations.entries())
        yield `${index + 1}. <a id="node:${entry.id}"></a>${plain(entry.data.description)}\n`;
      yield '\n';
      break;
    }
    case 'video': {
      const relative = await media(context, node);
      yield `[${plain(title ?? 'Video')}](${relative})\n\n${paragraph(node.data.caption)}`;
      const cues = context
        .children(node)
        .filter((child) => child.type === 'cue')
        .sort((a, b) => a.data.startMs - b.data.startMs);
      for (const entry of cues) {
        const { startMs, endMs, description } = entry.data;
        yield `- <a id="node:${entry.id}"></a>${timecode(startMs)}${endMs === undefined ? '' : `–${timecode(endMs)}`} — ${plain(description)}\n`;
      }
      yield '\n';
      break;
    }
    case 'code':
      yield `${paragraph(node.data.path)}${markdownCode(node.data.source, node.data.language)}\n\n`;
      break;
    case 'diff':
      yield `${markdownCode(node.data.patch, 'diff')}\n\n`;
      break;
    case 'mermaid':
      yield `${markdownCode(node.data.source, 'mermaid')}\n\n${paragraph(node.data.description)}`;
      break;
    case 'chart': {
      const svg = chartSvg(node.data);
      const digest = new Bun.CryptoHasher('sha256').update(svg).digest('hex');
      const relative = `assets/${digest}.svg`;
      if (!context.files.has(relative)) {
        await Bun.write(join(context.directory, relative), svg);
        context.files.add(relative);
      }
      yield `![${plain(node.data.title)}](${relative})\n\n${paragraph(node.data.description)}`;
      const table = node.data.series.flatMap((series) =>
        series.points.map(
          (point) => `| ${plain(series.name)} | ${plain(String(point.x))} | ${point.y ?? '—'} |`,
        ),
      );
      if (table.length)
        yield `| Series | ${plain(node.data.xLabel ?? 'X')} | ${plain(node.data.yLabel ?? 'Y')} |\n| --- | --- | --- |\n${table.join('\n')}\n\n`;
      break;
    }
    case 'findings':
      if (!node.children.length) yield 'No findings.\n\n';
      for (const child of context.children(node)) yield* markdown(context, child, depth + 1);
      break;
    case 'finding': {
      yield `${paragraph(node.data.severity)}${paragraph(node.data.description)}${paragraph(node.data.recommendation)}`;
      for (const reference of node.data.references) {
        const link = referenceLink(context, reference);
        // Markdown viewers vary in anchor support; keep the path and line readable.
        yield `- [${plain(link.label)}](#node:${reference.target})\n`;
      }
      yield '\n';
      break;
    }
  }
}
