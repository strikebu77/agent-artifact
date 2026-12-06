import { expect, test } from 'bun:test';
import { escape, inline, markdownCode, millis, patchFiles, timecode } from '../src/content.ts';
import { ArtifactError } from '../src/errors.ts';

test('inline markup is rendered safely and block structures are rejected', () => {
  expect(inline('A **bold** `a<b` and [link](https://example.com)')).toBe(
    'A <strong>bold</strong> <code>a&lt;b</code> and <a href="https://example.com">link</a>',
  );
  expect(escape(`<a title="a & b">It's HTML</a>`)).toBe(
    '&lt;a title=&quot;a &amp; b&quot;&gt;It&#x27;s HTML&lt;/a&gt;',
  );
  for (const input of [
    '![x](a.png)',
    '```mermaid\ngraph TD\n```',
    '# heading',
    '- list',
    'first\n\nsecond',
    '<img src=x>',
  ]) {
    expect(() => inline(input)).toThrow(ArtifactError);
  }
  expect(() => inline('[click](javascript:alert)')).toThrow(ArtifactError);
  expect(markdownCode('const x = "```";', 'ts')).toStartWith('````ts\n');
});

test('timecodes round trip at millisecond precision', () => {
  for (const time of [0, 1, 12000, 59999, 3600500]) expect(millis(timecode(time))).toBe(time);
  expect(() => millis('1:90')).toThrow(ArtifactError);
});

test('recognizes metadata-only Git patches and preserves whitespace in hunks', () => {
  const input =
    'diff --git a/before b/after\nsimilarity index 100%\nrename from before\nrename to after\n' +
    'diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n' +
    'diff --git a/code b/code\n--- a/code\n+++ b/code\n@@ -1 +1 @@\n-x\n+y  \n';
  const files = patchFiles(input);
  expect(files.map((file) => file.status)).toEqual(['renamed', 'binary', 'modified']);
  expect(files[2]?.hunks[0]?.lines).toEqual(['-x', '+y  ']);
  expect(() => patchFiles('not a patch')).toThrow(ArtifactError);
});
