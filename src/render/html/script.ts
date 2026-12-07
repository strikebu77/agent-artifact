import { createHash } from 'node:crypto';

export function inlineScript(source: string) {
  const text = source.replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script');
  const hash = createHash('sha256').update(text).digest('base64');
  return { tag: `<script>${text}</script>`, directive: `script-src 'sha256-${hash}'` };
}
