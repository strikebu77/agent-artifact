import mermaid from '../../../node_modules/mermaid/dist/mermaid.min.js' with { type: 'text' };
import { escape } from '../../content.ts';
import type { RenderContext } from '../context.ts';
import codeClient from './code/client.js' with { type: 'text' };
import compareClient from './compare/client.js' with { type: 'text' };
import compareStyle from './compare/style.css' with { type: 'text' };
import mermaidClient from './mermaid/client.js' with { type: 'text' };
import { renderNode } from './node.ts';
import sectionStyle from './section/style.css' with { type: 'text' };
import style from './style.css' with { type: 'text' };
import videoClient from './video/client.js' with { type: 'text' };

const styles = [style, compareStyle, sectionStyle].join('\n');
const clients = [videoClient, compareClient, codeClient];

const contentSecurityPolicy = [
  "default-src 'none'",
  'img-src data:',
  'media-src data:',
  'font-src data:',
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
].join('; ');

function scriptTag(text: string) {
  return `<script>${text.replace(/<\/script/gi, '<\\/script')}</script>`;
}

export async function* renderHtml(context: RenderContext) {
  const root = context.doc.nodes[context.doc.root]!;
  const title = root.type === 'section' ? root.data.title : 'Artifact';
  const hasMermaid = Object.values(context.doc.nodes).some((node) => node.type === 'mermaid');
  yield [
    '<!doctype html><html lang="en"><head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy}">`,
    `<title>${escape(title)}</title><style>${styles}</style>`,
    '</head><body>',
  ].join('');
  yield* renderNode(context, root, 1);
  if (hasMermaid) yield scriptTag(mermaid);
  const scripts = hasMermaid ? [...clients, mermaidClient] : clients;
  yield `${scriptTag(scripts.join('\n'))}</body></html>\n`;
}
