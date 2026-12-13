import { escape } from '../../../content.ts';

const keywords = new Set(
  'as async await break case catch class const continue def default do else enum except export extends false finally fn for from func function if impl import in interface let match new None null of package private public raise return self static struct switch throw true try type undefined use var void while yield True False'.split(
    ' ',
  ),
);
const slash =
  /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|\b(?:[a-zA-Z_]\w*|\d+(?:\.\d+)?)\b/g;
const hash = /#.*|"(?:\\.|[^"\\\n])*"|'[^'\n]*'|\b(?:[a-zA-Z_]\w*|\d+(?:\.\d+)?)\b/g;

// Split tokens crossing line boundaries so each source line can keep its own anchor.
export function highlightedLines(source: string, language?: string) {
  const lang = language?.toLowerCase();
  const pattern =
    lang && ['python', 'py', 'sh', 'bash', 'zsh', 'rb'].includes(lang)
      ? hash
      : lang &&
          [
            'js',
            'jsx',
            'javascript',
            'ts',
            'tsx',
            'typescript',
            'json',
            'go',
            'rs',
            'rust',
            'java',
            'c',
            'cpp',
            'cs',
            'swift',
          ].includes(lang)
        ? slash
        : null;
  if (!pattern) return source.split('\n').map((line) => escape(line));
  const parts: string[] = [];
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    const token = match[0];
    const kind = keywords.has(token)
      ? 'keyword'
      : /^\d/.test(token)
        ? 'number'
        : /^[/#]/.test(token)
          ? 'comment'
          : /^["'\x60]/.test(token)
            ? 'string'
            : null;
    if (!kind) continue;
    parts.push(escape(source.slice(cursor, match.index)));
    parts.push(
      token
        .split('\n')
        .map((line) => '<span class="syntax-' + kind + '">' + escape(line) + '</span>')
        .join('\n'),
    );
    cursor = match.index + token.length;
  }
  parts.push(escape(source.slice(cursor)));
  return parts.join('').split('\n');
}
