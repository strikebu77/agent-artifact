import { diff } from 'bun';
import { ArtifactError } from './errors.ts';

export const escape = Bun.escapeHTML;

export function inline(text: string, onLink?: (href: string) => void): string {
  const block = (type: string) => () => {
    throw new ArtifactError('BLOCK_IN_TEXT', 'Use a separate block for this content.', { type });
  };
  let paragraphs = 0;
  return Bun.markdown.render(
    text,
    {
      text: escape,
      codespan: (value) => `<code>${value}</code>`,
      strong: (value) => `<strong>${value}</strong>`,
      emphasis: (value) => `<em>${value}</em>`,
      strikethrough: (value) => `<del>${value}</del>`,
      link: (value, { href }) => {
        if (!/^(?:https?:\/\/|mailto:|#[A-Za-z0-9])/i.test(href)) {
          throw new ArtifactError('INVALID_LINK', 'Use an HTTP, HTTPS, mailto or document link.', { href });
        }
        onLink?.(href);
        return `<a href="${escape(href)}">${value}</a>`;
      },
      paragraph: (value) => (++paragraphs === 1 ? value : block('paragraph')()),
      heading: block('heading'),
      blockquote: block('blockquote'),
      code: block('code'),
      list: block('list'),
      hr: block('separator'),
      table: block('table'),
      image: block('image'),
      html: block('html'),
    },
    { tables: true, strikethrough: true },
  );
}

export function markdownCode(source: string, language = ''): string {
  const longest = Math.max(2, ...Array.from(source.matchAll(/`+/g), (match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language}\n${source}${source.endsWith('\n') ? '' : '\n'}${fence}`;
}

export function patchFiles(source: string) {
  const chunks = source.replaceAll('\r\n', '\n').split(/(?=^diff --git )/m);
  try {
    const files = chunks.flatMap((chunk) => {
      const metadata = chunk.split(/\n(?=--- |@@ )/, 1)[0]!;
      const paths = /^diff --git (?:"a\/(.*?)"|a\/(.*?)) (?:"b\/(.*?)"|b\/(.*?))$/m.exec(metadata);
      const from = /^rename from (.+)$/m.exec(metadata)?.[1];
      const to = /^rename to (.+)$/m.exec(metadata)?.[1];
      const binary = /^(?:GIT binary patch|Binary files .* differ)$/m.test(metadata);
      const clean = (path: string | undefined, prefix: string) =>
        path?.startsWith(prefix) ? path.slice(2) : path;
      return diff.parsePatch(chunk).map((file) => {
        const before = clean(file.oldFileName, 'a/') ?? from ?? (paths?.[1] || paths?.[2]);
        const after = clean(file.newFileName, 'b/') ?? to ?? (paths?.[3] || paths?.[4]);
        const status = binary
          ? 'binary'
          : from && to
            ? 'renamed'
            : before === '/dev/null' || /^new file mode /m.test(metadata)
              ? 'added'
              : after === '/dev/null' || /^deleted file mode /m.test(metadata)
                ? 'deleted'
                : 'modified';
        if (!before && !after && file.hunks.length === 0)
          throw new Error('No unified diff file headers or hunks found.');
        return { before, after, status, hunks: file.hunks } as const;
      });
    });
    if (!files.length) throw new Error('No unified diff file headers or hunks found.');
    return files;
  } catch (error) {
    throw new ArtifactError('INVALID_DIFF', (error as Error).message);
  }
}

export const nodeAnchor = (id: string) => `node:${id}`;
export const diffAnchor = (id: string, side: string, path: string, line: number) =>
  `diff:${id}:${side}:${Buffer.from(path).toString('base64url')}:${line}`;
export const codeAnchor = (id: string, line: number) => `code:${id}:${line}`;

export function timecode(ms: number): string {
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  if (!parts[0]) parts.shift();
  const suffix = ms % 1000 ? `.${String(ms % 1000).padStart(3, '0')}` : '';
  return parts.map((part) => String(part).padStart(2, '0')).join(':') + suffix;
}

export function millis(value: string): number {
  if (!/^\d+(?::[0-5]\d){0,2}(?:\.\d{1,3})?$/.test(value)) {
    throw new ArtifactError('INVALID_TIMECODE', 'Use seconds or MM:SS[.mmm].', { value });
  }
  return Math.round(value.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0) * 1000);
}
