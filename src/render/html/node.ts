import { escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import type { RenderContext } from '../context.ts';
import { referenceLink } from '../references.ts';
import { renderChart } from './chart.ts';
import { renderCode } from './code/render.ts';
import { renderComparison } from './compare/render.ts';
import { renderDiff } from './diff.ts';
import { heading, nodeIdAttribute, paragraph } from './elements.ts';
import { renderImage } from './image.ts';
import { renderMermaid } from './mermaid/render.ts';
import type { MermaidRenderer } from './mermaid/svg.ts';
import { renderContents, renderSectionHeading } from './section/render.ts';
import { renderVideo } from './video/render.ts';

function renderList(context: RenderContext, node: Extract<DocNode, { type: 'list' }>, depth: number) {
  const tag = node.data.ordered ? 'ol' : 'ul';
  const items = context
    .children(node)
    .filter((child) => child.type === 'item')
    .map((item) => `<li ${nodeIdAttribute(item)}>${context.content.inline(item.data.text)}</li>`)
    .join('');
  return `<div ${nodeIdAttribute(node)}>${heading(node.data.title, depth)}<${tag}>${items}</${tag}></div>`;
}

function renderFinding(context: RenderContext, node: Extract<DocNode, { type: 'finding' }>, depth: number) {
  const links = node.data.references
    .map((reference) => referenceLink(context, reference))
    .map(({ anchor, label }) => `<li><a href="#${escape(anchor)}">${escape(label)}</a></li>`)
    .join('');
  return [
    `<li ${nodeIdAttribute(node)}>`,
    heading(node.data.title, depth),
    paragraph(node.data.severity),
    paragraph(node.data.description),
    paragraph(node.data.recommendation),
    links ? `<ul>${links}</ul>` : '',
    '</li>',
  ].join('');
}

export async function* renderNode(
  context: RenderContext & { diagrams: MermaidRenderer },
  node: DocNode,
  depth: number,
): AsyncGenerator<string> {
  switch (node.type) {
    case 'section': {
      const isRoot = node.id === context.doc.root;
      const tag = isRoot ? 'main' : 'section';
      yield `<${tag} ${nodeIdAttribute(node)}>${renderSectionHeading(node, depth)}`;
      if (node.data.description) yield `<p>${context.content.inline(node.data.description)}</p>`;
      if (isRoot) yield renderContents(context, node);
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      yield `</${tag}>`;
      break;
    }
    case 'row': {
      const { columns } = node.data;
      const columnStyle = columns
        ? ` style="--column-width:max(205px, calc((100% - ${(columns - 1) * 0.75}rem) / ${columns}))"`
        : '';
      yield `<div ${nodeIdAttribute(node)} class="row"${columnStyle}>`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth);
      yield '</div>';
      break;
    }
    case 'text': {
      const text = context.content.inline(node.data.text);
      yield `<div ${nodeIdAttribute(node)}>${heading(node.data.title, depth)}<p>${text}</p></div>`;
      break;
    }
    case 'list':
      yield renderList(context, node, depth);
      break;
    case 'image':
      yield* renderImage(node, await context.media(node), context.annotations(node), depth);
      break;
    case 'compare':
      yield* renderComparison(context, node, depth);
      break;
    case 'video':
      yield* renderVideo(context, node, depth);
      break;
    case 'code':
      yield renderCode(node, depth);
      break;
    case 'diff':
      yield renderDiff(context, node, depth);
      break;
    case 'chart':
      yield renderChart(node, depth);
      break;
    case 'mermaid':
      yield renderMermaid(node, depth, await context.diagrams.render(node));
      break;
    case 'findings': {
      const hasFindings = node.children.length > 0;
      const listStart = hasFindings ? '<ol>' : '<p>No findings.</p>';
      yield `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}${listStart}`;
      for (const finding of context.children(node)) yield* renderNode(context, finding, depth + 1);
      yield hasFindings ? '</ol></div>' : '</div>';
      break;
    }
    case 'finding':
      yield renderFinding(context, node, depth);
      break;
  }
}
