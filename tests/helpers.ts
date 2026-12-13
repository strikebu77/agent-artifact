import { cp, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { mediaCommand } from '../src/media.ts';
import { assetSchema, documentSchema } from '../src/schema.ts';

const source = join(import.meta.dir, '../src/cli.ts');
export const directory = async () => realpath(await mkdtemp(join(tmpdir(), 'agent-artifact-')));

export async function savedReport(folder: string) {
  const id = 'saved-report';
  const root = join(folder, '.artifacts', id);
  await cp(new URL('./fixtures/report-v2/', import.meta.url), root, { recursive: true });
  // Tests may edit the input shape to exercise validation of hand-written manifests.
  const doc: z.input<typeof documentSchema> = documentSchema.parse(
    await Bun.file(join(root, 'artifact.json')).json(),
  );
  return { id, root, doc };
}

const response = z.discriminatedUnion('ok', [
  z.looseObject({
    ok: z.literal(true),
    error: z.never().optional(),
    revision: z.int().positive().optional(),
  }),
  z.looseObject({ ok: z.literal(false), error: z.looseObject({ code: z.string(), message: z.string() }) }),
]);
const assetResponse = assetSchema.extend({ ok: z.literal(true) });
const markdownResponse = z.looseObject({
  format: z.literal('md'),
  path: z.string(),
  entry: z.string(),
  bytes: z.int().nonnegative(),
});

export function artifactCli(cwd: string, configHome = join(cwd, '.config')) {
  async function cli(args: string[], input?: string | Uint8Array, env?: NodeJS.ProcessEnv) {
    const command = Bun.env.ARTIFACT_TEST_BIN
      ? [resolve(Bun.env.ARTIFACT_TEST_BIN), ...args]
      : [process.execPath, source, ...args];
    const child = Bun.spawn(command, {
      cwd,
      env: { ...Bun.env, ...env, XDG_CONFIG_HOME: configHome },
      stdin:
        input === undefined
          ? 'ignore'
          : new Blob([typeof input === 'string' ? input : Uint8Array.from(input)]),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [out, stderr, status] = await Promise.all([
      Bun.readableStreamToText(child.stdout),
      Bun.readableStreamToText(child.stderr),
      child.exited,
    ]);
    if (stderr) throw new Error(stderr);
    const body = response.parse(JSON.parse(out));
    const expectedStatus = body.ok ? 0 : body.error.code === 'REVISION_CONFLICT' ? 3 : 1;
    if (status !== expectedStatus)
      throw new Error(`Inconsistent CLI response for exit code ${status}: ${out}`);
    return { status, body };
  }

  async function ok(args: string[], input?: string | Uint8Array) {
    const result = await cli(args, input);
    if (!result.body.ok) throw new Error(JSON.stringify(result));
    return result.body;
  }

  async function getAsset(artifactId: string, id: string) {
    return assetResponse.parse(await ok(['get', artifactId, '--id', id]));
  }

  async function markdown(artifactId: string, ...flags: string[]) {
    return markdownResponse.parse(await ok(['export', artifactId, '--format', 'md', ...flags]));
  }

  return { cli, ok, getAsset, markdown };
}

export async function fixture(folder: string, allCharts = false) {
  const { ok } = artifactCli(folder);
  const id = 'source';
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
  await ok(['create', id, '--title', 'Export review']);
  const operations = [
    { op: 'import', id: 'screen-file', source: png },
    { op: 'import', id: 'video-file', source: mp4 },
    { op: 'add', id: 'evidence', type: 'section', data: { title: 'Evidence' } },
    {
      op: 'add',
      id: 'summary',
      parent: 'evidence',
      type: 'text',
      data: { text: '**Faster** export and clear progress.' },
    },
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
      parent: 'evidence',
      type: 'code',
      data: { title: 'Code', language: 'ts', source: 'const x = "</script><img src=x>";\nexport { x };' },
    },
    {
      op: 'add',
      id: 'patch',
      parent: 'evidence',
      type: 'diff',
      data: {
        patch: 'diff --git a/src.ts b/src.ts\n--- a/src.ts\n+++ b/src.ts\n@@ -1 +1 @@\n-slow\n+fast\n',
      },
    },
    { op: 'add', id: 'review', parent: 'evidence', type: 'findings', data: {} },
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
  await ok(['apply', id, '--input', '-'], JSON.stringify(operations));
  return id;
}
