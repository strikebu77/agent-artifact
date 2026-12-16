import { renderTable } from './table/render.ts';
import { escape } from '../../content.ts';
import type { DocNode } from '../../schema.ts';
import type { RenderContext } from '../context.ts';
import { renderChart } from './chart.ts';
import { renderCode } from './code/render.ts';
import { renderComparison } from './compare/render.ts';
import { renderDiff } from './diff.ts';
import { citations, sources, heading, listRow, nodeIdAttribute, reportList } from './elements.ts';
import { renderFindings } from './findings/render.ts';
import { renderImage } from './image.ts';
import { renderMermaid } from './mermaid/render.ts';
import type { MermaidRenderer } from './mermaid/svg.ts';
import { renderContents, renderSectionHeading } from './section/render.ts';
import { renderVideo } from './video/render.ts';

function renderList(context: RenderContext, node: Extract<DocNode, { type: 'list' }>, depth: number) {
  const { ordered, title } = node.data;
  const panel = title ? ' class="block"' : '';
  const items = context
    .children(node)
    .filter((child) => child.type === 'item')
    .map((item, index) =>
      listRow(item, context.content.inline(item.data.text), ordered ? index + 1 : undefined),
    )
    .join('');
  return `<div ${nodeIdAttribute(node)}${panel}>${heading(title, depth)}${reportList(ordered ? 'ol' : 'ul', items)}</div>`;
}

export async function* renderNode(
  context: RenderContext & { diagrams: MermaidRenderer; icon: string },
  node: DocNode,
  depth: number,
): AsyncGenerator<string> {
  const { locale } = context;
  const { labels } = locale;
  switch (node.type) {
    case 'artifact':
    case 'section': {
      const isRoot = node.type === 'artifact';
      const tag = isRoot ? 'main' : 'section';
      yield `<${tag} ${nodeIdAttribute(node)}>`;
      if (isRoot) yield '<header class="report-header">';
      yield renderSectionHeading(node, depth, isRoot ? context.icon : undefined);
      if (node.data.description) {
        yield `<p class="section-description">${context.content.inline(node.data.description)}</p>`;
      }
      if (isRoot) yield `</header>${renderContents(context, node)}`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      if (isRoot) yield sources(context);
      yield `</${tag}>`;
      break;
    }
    case 'row': {
      yield `<div ${nodeIdAttribute(node)} class="row">`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth);
      yield '</div>';
      break;
    }
    case 'metric': {
      const { value, comparison } = locale.metricValues(node.data);
      yield `<figure ${nodeIdAttribute(node)}><figcaption>${escape(node.data.title)}</figcaption>${heading(value, depth)}${comparison ? '<p class="media-caption">' + escape(comparison) + '</p>' : ''}</figure>`;
      break;
    }
    case 'callout': {
      const { title, kind, text } = node.data;
      yield `<aside ${nodeIdAttribute(node)} class="block" data-callout="${kind}">${heading(title ?? labels.callout[kind], depth)}<p>${context.content.inline(text)}${citations(context, node)}</p></aside>`;
      break;
    }
    case 'properties': {
      const rows = node.data.entries
        .map((e) => `<dt>${escape(e.label)}</dt><dd>${escape(e.value)}</dd>`)
        .join('');
      yield `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}<dl class="properties">${rows}</dl></div>`;
      break;
    }
    case 'table': {
      yield renderTable(node, depth, locale);
      break;
    }
    case 'details': {
      yield `<details ${nodeIdAttribute(node)} class="block"><summary>${escape(node.data.title)}</summary>`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      yield '</details>';
      break;
    }
    case 'tabs':
    case 'tab': {
      yield node.type === 'tab'
        ? `<div ${nodeIdAttribute(node)} data-tab="${escape(node.data.title)}" role="tabpanel" class="block" hidden>`
        : `<div ${nodeIdAttribute(node)} data-tabs class="block">${heading(node.data.title, depth)}`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      yield '</div>';
      break;
    }
    case 'checklist': {
      const items = context.children(node).filter((c) => c.type === 'check');
      const progress = locale.progress(items.filter((c) => c.data.done).length, items.length);
      const rows = items
        .map((c) =>
          listRow(
            c,
            `<span aria-label="${escape(c.data.done ? labels.complete : labels.pending)}" role="img">${c.data.done ? '☑' : '☐'}</span> ${context.content.inline(c.data.text)}`,
          ),
        )
        .join('');
      yield `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}<p class="media-caption">${progress}</p>${reportList('ul', rows, 'checklist')}</div>`;
      break;
    }
    case 'steps':
      yield `<div ${nodeIdAttribute(node)}>${heading(node.data.title, depth)}<ol class="steps">`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      yield '</ol></div>';
      break;
    case 'step':
      yield `<li ${nodeIdAttribute(node)}>${heading(node.data.title, depth)}`;
      if (node.data.description) yield '<p>' + context.content.inline(node.data.description) + '</p>';
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      yield '</li>';
      break;
    case 'timeline': {
      const events = context.children(node).filter((c) => c.type === 'event');
      const rows = events
        .map((c) =>
          listRow(
            c,
            '<span class="media-caption">' +
              escape(c.data.time) +
              '</span>' +
              heading(c.data.title, depth + 1) +
              (c.data.description ? '<p>' + escape(c.data.description) + '</p>' : ''),
          ),
        )
        .join('');
      yield `<div ${nodeIdAttribute(node)} class="block">${heading(node.data.title, depth)}${reportList('ol', rows)}</div>`;
      break;
    }
    case 'quote': {
      const { title, text, author } = node.data;
      yield `<figure ${nodeIdAttribute(node)}>${heading(title, depth)}<blockquote><p>${context.content.inline(text)}${citations(context, node)}</p></blockquote>${author ? '<figcaption>— ' + escape(author) + '</figcaption>' : ''}</figure>`;
      break;
    }
    case 'gallery': {
      yield `<div ${nodeIdAttribute(node)} data-gallery>${heading(node.data.title, depth)}`;
      for (const child of context.children(node)) yield* renderNode(context, child, depth + 1);
      yield '</div>';
      break;
    }
    case 'text': {
      const text = context.content.inline(node.data.text);
      yield `<div ${nodeIdAttribute(node)}>${heading(node.data.title, depth)}<p>${text}${citations(context, node)}</p></div>`;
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
      yield renderCode(node, depth, labels);
      break;
    case 'diff':
      yield renderDiff(context, node, depth);
      break;
    case 'chart':
      yield renderChart(node, depth, locale);
      break;
    case 'mermaid':
      yield renderMermaid(node, depth, await context.diagrams.render(node), labels);
      break;
    case 'findings':
      yield renderFindings(context, node, depth);
      break;
  }
}
