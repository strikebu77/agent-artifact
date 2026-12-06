import { cp, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaCommand } from '../src/media.ts';

const source = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
export const directory = () => mkdtemp(join(tmpdir(), 'agent-artifact-'));

export async function savedReport(folder: string) {
  const root = join(folder, 'saved-report');
  await cp(new URL('./fixtures/report-v1/', import.meta.url), root, { recursive: true });
  return root;
}

export async function cli(args: string[], input?: string | Uint8Array, env?: NodeJS.ProcessEnv) {
  const command = Bun.env.ARTIFACT_TEST_BIN
    ? [Bun.env.ARTIFACT_TEST_BIN, ...args]
    : [process.execPath, source, ...args];
  const child = Bun.spawn(command, {
    env,
    stdin:
      input === undefined ? 'ignore' : new Blob([typeof input === 'string' ? input : Uint8Array.from(input)]),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (stderr) throw new Error(stderr);
  return { status, body: JSON.parse(out) };
}

export async function ok(args: string[], input?: string | Uint8Array) {
  const result = await cli(args, input);
  if (result.status !== 0 || !result.body.ok) throw new Error(JSON.stringify(result));
  return result.body;
}

export async function fixture(folder: string, allCharts = false) {
  const root = join(folder, 'source');
  const png = join(folder, 'capture.png');
  const mp4 = join(folder, 'clip.mp4');
  await mediaCommand('ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=360x200',
    '-frames:v',
    '1',
    png,
  ]);
  await mediaCommand('ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=green:s=360x200:d=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000:duration=2',
    '-c:v',
    'mpeg4',
    '-c:a',
    'aac',
    mp4,
  ]);
  await ok(['create', root, '--title', 'Export review']);
  const operations = [
    { op: 'import', id: 'screen-file', source: png },
    { op: 'import', id: 'video-file', source: mp4 },
    { op: 'add', id: 'summary', type: 'text', data: { text: '**Faster** export and clear progress.' } },
    { op: 'add', id: 'evidence', type: 'section', data: { title: 'Evidence' } },
    { op: 'add', id: 'row', parent: 'evidence', type: 'row', data: { columns: 2 } },
    {
      op: 'add',
      id: 'screen',
      parent: 'row',
      type: 'image',
      data: { title: 'Screen', asset: 'screen-file', alt: 'Export button' },
    },
    {
      op: 'add',
      id: 'arrow',
      parent: 'screen',
      type: 'annotation',
      data: {
        description: 'Export button',
        geometry: { shape: 'line', from: [0.1, 0.2], to: [0.7, 0.6], endMarker: 'arrow' },
        style: { color: 'white', pattern: 'dashed' },
      },
    },
    { op: 'add', id: 'movie', parent: 'row', type: 'video', data: { asset: 'video-file' } },
    {
      op: 'add',
      id: 'cue',
      parent: 'movie',
      type: 'cue',
      data: { startMs: 500, endMs: 1000, description: 'Progress appears' },
    },
    {
      op: 'add',
      id: 'compare',
      parent: 'evidence',
      type: 'compare',
      data: { title: 'Before and after', layout: 'slider' },
    },
    {
      op: 'add',
      id: 'before',
      parent: 'compare',
      type: 'image',
      data: { asset: 'screen-file', alt: 'Before' },
    },
    {
      op: 'add',
      id: 'after',
      parent: 'compare',
      type: 'image',
      data: { asset: 'screen-file', alt: 'After' },
    },
    {
      op: 'add',
      id: 'code',
      type: 'code',
      data: { title: 'Code', language: 'ts', source: 'const x = "</script><img src=x>";\nexport { x };' },
    },
    { op: 'add', id: 'diagram', type: 'mermaid', data: { source: 'flowchart TD\n  A[Start] --> B[Export]' } },
    {
      op: 'add',
      id: 'patch',
      type: 'diff',
      data: {
        patch: 'diff --git a/src.ts b/src.ts\n--- a/src.ts\n+++ b/src.ts\n@@ -1 +1 @@\n-slow\n+fast\n',
      },
    },
    { op: 'add', id: 'review', type: 'findings', data: {} },
    {
      op: 'add',
      id: 'finding',
      parent: 'review',
      type: 'finding',
      data: {
        title: 'Review',
        description: 'Behavior changed here.',
        references: [
          { target: 'arrow' },
          { target: 'patch', path: 'src.ts', line: 1, side: 'after' },
          { target: 'cue' },
        ],
      },
    },
    ...(allCharts ? ['line', 'scatter', 'pie', 'bar'] : ['line']).map((kind) => ({
      op: 'add',
      id: `chart-${kind}`,
      type: 'chart',
      parent: 'row',
      data: {
        title: kind,
        description: 'Timing',
        kind,
        yLabel: 'ms',
        series: [
          {
            name: 'Measured',
            points: [
              { x: 1, y: 1 },
              { x: 2, y: null },
              { x: 3, y: kind === 'bar' ? -2 : 2 },
            ],
          },
        ],
      },
    })),
  ];
  await ok(['apply', root, '--input', '-'], JSON.stringify(operations));
  return root;
}
