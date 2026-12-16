import { cp, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { mediaCommand } from '../src/media.ts';
import { assetSchema, documentSchema, type NodeType } from '../src/schema.ts';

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

  async function add(
    artifactId: string,
    type: NodeType,
    parent: string | undefined,
    id: string | undefined,
    data: Record<string, unknown> = {},
  ) {
    const args = ['add', artifactId, type];
    if (parent) args.push('--parent', parent);
    if (id) args.push('--id', id);
    return ok([...args, '--data', JSON.stringify(data)]);
  }

  return { cli, ok, add, getAsset, markdown };
}

export async function fixture(folder: string, allCharts = false) {
  const { ok, add } = artifactCli(folder);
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
  await ok(['import', id, png, '--id', 'screen-file']);
  await ok(['import', id, mp4, '--id', 'video-file']);
  await add(id, 'section', undefined, 'evidence', { title: 'Evidence' });
  await add(id, 'text', 'evidence', 'summary', { text: '**Faster** export and clear progress.' });
  await add(id, 'row', 'evidence', 'row');
  await add(id, 'image', 'row', 'screen', { title: 'Screen', asset: 'screen-file', alt: 'Export button' });
  await ok([
    'add',
    id,
    'arrow',
    '--parent',
    'screen',
    '--id',
    'arrow',
    '--from',
    '0.1,0.2',
    '--to',
    '0.7,0.6',
    '--description',
    'Export button',
    '--color',
    'white',
    '--pattern',
    'dashed',
  ]);
  await add(id, 'video', 'row', 'movie', { asset: 'video-file' });
  await add(id, 'cue', 'movie', 'cue', { startMs: 500, endMs: 1000, description: 'Progress appears' });
  await add(id, 'compare', 'evidence', 'compare', { title: 'Before and after', layout: 'slider' });
  await add(id, 'image', 'compare', 'before', { asset: 'screen-file', alt: 'Before' });
  await add(id, 'image', 'compare', 'after', { asset: 'screen-file', alt: 'After' });
  await add(id, 'code', 'evidence', 'code', {
    title: 'Code',
    language: 'ts',
    source: 'const x = "</script><img src=x>";\nexport { x };',
  });
  await add(id, 'diff', 'evidence', 'patch', {
    patch: 'diff --git a/src.ts b/src.ts\n--- a/src.ts\n+++ b/src.ts\n@@ -1 +1 @@\n-slow\n+fast\n',
  });
  await add(id, 'findings', 'evidence', 'review');
  await add(id, 'finding', 'review', 'finding', {
    title: 'Review',
    description: 'Behavior changed here.',
    references: [
      { target: 'arrow' },
      { target: 'patch', path: 'src.ts', line: 1, side: 'after' },
      { target: 'cue' },
    ],
  });
  for (const kind of allCharts ? ['line', 'scatter', 'pie', 'bar'] : ['line']) {
    await add(id, 'chart', 'row', `chart-${kind}`, {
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
    });
  }
  return id;
}
