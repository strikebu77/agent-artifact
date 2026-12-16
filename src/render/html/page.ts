import { escape } from '../../content.ts';
import type { NodeType } from '../../schema.ts';
import { hasFindingSummary, type RenderContext } from '../context.ts';
import chartStyle from './chart.css' with { type: 'text' };
import chartClient from './chart/client.js' with { type: 'text' };
import codeClient from './code/client.js' with { type: 'text' };
import sourceStyle from './code/source.css' with { type: 'text' };
import codeStyle from './code/style.css' with { type: 'text' };
import compareClient from './compare/client.js' with { type: 'text' };
import compareStyle from './compare/style.css' with { type: 'text' };
import controlsClient from './controls.client.js' with { type: 'text' };
import controlsStyle from './controls.css' with { type: 'text' };
import diffStyle from './diff/style.css' with { type: 'text' };
import { renderReportIcon } from './favicon.ts';
import backlinksClient from './findings/backlinks.client.js' with { type: 'text' };
import findingsClient from './findings/client.js' with { type: 'text' };
import findingsStyle from './findings/style.css' with { type: 'text' };
import imageStyle from './image.css' with { type: 'text' };
import annotationClient from './image/annotations.client.js' with { type: 'text' };
import imageClient from './image/client.js' with { type: 'text' };
import galleryClient from './image/gallery.client.js' with { type: 'text' };
import galleryStyle from './image/gallery.css' with { type: 'text' };
import viewportClient from './image/viewport.client.js' with { type: 'text' };
import listStyle from './list.css' with { type: 'text' };
import mediaClient from './media.client.js' with { type: 'text' };
import mermaidStyle from './mermaid/style.css' with { type: 'text' };
import { MermaidRenderer } from './mermaid/svg.ts';
import { renderNode } from './node.ts';
import rowStyle from './row.css' with { type: 'text' };
import { inlineScript } from './script.ts';
import sectionClient from './section/client.js' with { type: 'text' };
import contentsClient from './section/contents.client.js' with { type: 'text' };
import contentsStyle from './section/contents.css' with { type: 'text' };
import sectionStyle from './section/style.css' with { type: 'text' };
import style from './style.css' with { type: 'text' };
import tableClient from './table/client.js' with { type: 'text' };
import { hasTableSearch } from './table/render.ts';
import searchClient from './table/search.client.js' with { type: 'text' };
import tableStyle from './table/style.css' with { type: 'text' };
import tabsClient from './tabs/client.js' with { type: 'text' };
import tabsStyle from './tabs/style.css' with { type: 'text' };
import tokens from './tokens.css' with { type: 'text' };
import videoClient from './video/client.js' with { type: 'text' };
import videoStyle from './video/style.css' with { type: 'text' };

function resources({ doc, locale, mediaRefs, reviews, sectionCount }: RenderContext) {
  const nodes = Object.values(doc.nodes);
  const used = new Set(nodes.map((node) => node.type));
  const has = (...types: NodeType[]) => types.some((type) => used.has(type));
  const summaries = nodes.some(hasFindingSummary);
  const styles = [tokens, style, sectionStyle];
  const clients: string[] = [];
  const { controls, finding } = locale.labels;
  const ui: Partial<typeof controls> & { finding?: typeof finding } = {};
  function client(source: string, ...keys: (keyof typeof controls)[]) {
    clients.push(source);
    for (const key of keys) ui[key] = controls[key];
  }

  if (has('row', 'compare')) styles.push(rowStyle);
  // The mobile contents button appears only on longer outlines.
  if (
    sectionCount > 3 ||
    summaries ||
    has('chart', 'table', 'tabs', 'details', 'image', 'cue', 'code', 'diff')
  )
    styles.push(controlsStyle);
  if (has('list', 'properties', 'checklist', 'steps', 'timeline', 'annotation', 'cue', 'findings'))
    styles.push(listStyle);
  if (mediaRefs.size) client(mediaClient);
  client(sectionClient, 'readingProgress', 'backToTop');
  if (sectionCount > 1) {
    styles.push(contentsStyle);
    client(contentsClient);
  }
  if (has('chart', 'table')) styles.push(tableStyle);
  if (has('chart')) {
    styles.push(chartStyle);
    client(chartClient);
  }
  if (has('table')) client(tableClient);
  if (nodes.some(hasTableSearch)) client(searchClient);
  if (has('tabs')) {
    styles.push(tabsStyle);
    client(tabsClient, 'variants');
  }
  if (has('annotation')) {
    client(controlsClient);
    client(annotationClient, 'annotations');
  }
  if (has('image')) {
    styles.push(imageStyle);
    client(viewportClient);
    client(imageClient, 'close', 'enlarge');
  }
  if (has('gallery')) {
    styles.push(galleryStyle);
    client(galleryClient, 'previous', 'next');
  }
  if (has('compare')) {
    styles.push(compareStyle);
    client(compareClient);
  }
  if (has('video')) styles.push(videoStyle);
  if (has('cue')) client(videoClient);
  if (has('code', 'diff')) styles.push(sourceStyle);
  if (has('code')) {
    styles.push(codeStyle);
    client(codeClient, 'copied', 'copyUnavailable');
  }
  if (has('diff')) styles.push(diffStyle);
  if (has('mermaid')) styles.push(mermaidStyle);
  if (has('findings')) styles.push(findingsStyle);
  if (reviews.size) client(backlinksClient);
  if (summaries) {
    ui.finding = finding;
    client(findingsClient, 'filterSeverity', 'filterStatus', 'allSeverities', 'allStatuses');
  }
  const script = inlineScript(`const ui = ${JSON.stringify(ui)};\n${clients.join('\n')}`);
  return { styles: styles.join('\n'), script };
}

export async function* renderHtml(context: RenderContext) {
  await using diagrams = new MermaidRenderer();
  const { lang } = context.locale;
  const { styles, script } = resources(context);
  const contentSecurityPolicy = [
    "default-src 'none'",
    'img-src data:',
    'media-src data:',
    script.directive,
    "style-src 'unsafe-inline'",
  ].join('; ');
  const root = context.doc.nodes[context.doc.root]!;
  const title = root.type === 'artifact' ? root.data.title : 'Artifact';
  const icon = renderReportIcon(context.doc);
  const favicon = `data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}`;
  yield [
    `<!doctype html><html lang="${escape(lang)}"><head>`,
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy}">`,
    `<link rel="icon" type="image/svg+xml" sizes="any" href="${favicon}">`,
    `<title>${escape(title)}</title><style>${styles}</style>`,
    '</head><body>',
  ].join('');
  yield* renderNode({ ...context, diagrams, icon }, root, 1);
  yield `${script.tag}</body></html>\n`;
}
