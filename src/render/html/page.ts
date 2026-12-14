import { escape } from '../../content.ts';
import type { RenderContext } from '../context.ts';
import chartStyle from './chart.css' with { type: 'text' };
import codeClient from './code/client.js' with { type: 'text' };
import codeStyle from './code/style.css' with { type: 'text' };
import compareClient from './compare/client.js' with { type: 'text' };
import compareStyle from './compare/style.css' with { type: 'text' };
import controlsClient from './controls.client.js' with { type: 'text' };
import controlsStyle from './controls.css' with { type: 'text' };
import { renderReportIcon } from './favicon.ts';
import findingsStyle from './findings/style.css' with { type: 'text' };
import { fontStyles } from './fonts/styles.ts';
import viewportClient from './image/viewport.client.js' with { type: 'text' };
import imageStyle from './image.css' with { type: 'text' };
import listStyle from './list.css' with { type: 'text' };
import mermaidStyle from './mermaid/style.css' with { type: 'text' };
import { MermaidRenderer } from './mermaid/svg.ts';
import { renderNode } from './node.ts';
import { inlineScript } from './script.ts';
import sectionStyle from './section/style.css' with { type: 'text' };
import style from './style.css' with { type: 'text' };
import tokens from './tokens.css' with { type: 'text' };
import videoClient from './video/client.js' with { type: 'text' };
import videoStyle from './video/style.css' with { type: 'text' };

import sectionClient from './section/client.js' with { type: 'text' };
import tableClient from './table/client.js' with { type: 'text' };
import chartClient from './chart/client.js' with { type: 'text' };
import tabsClient from './tabs/client.js' with { type: 'text' };
import imageClient from './image/client.js' with { type: 'text' };
import diffClient from './diff/client.js' with { type: 'text' };
import findingsClient from './findings/client.js' with { type: 'text' };
const styles = [
  tokens,
  style,
  controlsStyle,
  listStyle,
  sectionStyle,
  imageStyle,
  compareStyle,
  videoStyle,
  codeStyle,
  chartStyle,
  mermaidStyle,
  findingsStyle,
].join('\n');
const clients = [
  chartClient,
  tableClient,
  sectionClient,
  tabsClient,
  controlsClient,
  viewportClient,
  imageClient,
  diffClient,
  findingsClient,
  videoClient,
  compareClient,
  codeClient,
].join('\n');

export async function* renderHtml(context: RenderContext) {
  await using diagrams = new MermaidRenderer();
  const { lang, labels } = context.locale;
  const { controls, finding } = labels;
  const script = inlineScript(`const ui = ${JSON.stringify({ ...controls, finding })};\n${clients}`);
  const contentSecurityPolicy = [
    "default-src 'none'",
    'img-src data:',
    'media-src data:',
    'font-src data:',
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
    `<title>${escape(title)}</title><style>${await fontStyles()}\n${styles}</style>`,
    '</head><body>',
  ].join('');
  yield* renderNode({ ...context, diagrams, icon }, root, 1);
  yield `${script.tag}</body></html>\n`;
}
