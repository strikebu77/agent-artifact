import { expect, test } from 'bun:test';
import { readdir, rm, symlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { directory } from './helpers.ts';
import { readDocument } from '../src/store.ts';

const repo = resolve(import.meta.dir, '..');
const examples = join(repo, 'examples');
const entries = await readdir(examples, { withFileTypes: true });
for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const id = entry.name;
  test(
    'documented ' + id + ' commands validate and export',
    async () => {
      const folder = await directory();
      try {
        for (const dir of ['examples', 'demo']) await symlink(join(repo, dir), join(folder, dir));
        const base = join(examples, id);
        const readme = await Bun.file(join(base, 'README.md')).text();
        const title = readme.split('\n')[0]!.slice(2);
        expect(readme).toContain('[Offline preview](artifact.html)');
        const commands = /```sh\n([\s\S]*?)\n```/.exec(readme)![1]!;
        expect(commands).toContain(`artifact validate ${id}`);
        const binary = Bun.env.ARTIFACT_TEST_BIN;
        const run = binary ? '"$CLI" "$@"' : '"$BUN" "$CLI" "$@"';
        const child = Bun.spawn(['sh', '-ec', `artifact() { ${run}; }\n${commands}`], {
          cwd: folder,
          env: {
            ...Bun.env,
            XDG_CONFIG_HOME: join(folder, '.config'),
            BUN: process.execPath,
            CLI: binary ? resolve(binary) : join(repo, 'src/cli.ts'),
          },
          stdout: 'pipe',
          stderr: 'pipe',
        });
        const [status, out, error] = await Promise.all([
          child.exited,
          Bun.readableStreamToText(child.stdout),
          Bun.readableStreamToText(child.stderr),
        ]);
        if (status || error) throw new Error(out + error);
        const root = join(folder, '.artifacts', id);
        const doc = await readDocument(root);
        const md = await Bun.file(join(root, 'exports/markdown/index.md')).text();
        expect(md).toContain('# ' + title);
        for (const file of [join(root, 'exports/artifact.html'), join(base, 'artifact.html')]) {
          const html = await Bun.file(file).text();
          expect(html.includes('<title>' + title + '</title>')).toBe(true);
          for (const node of Object.keys(doc.nodes))
            expect(html.includes('id="node:' + node + '"')).toBe(true);
        }
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
    30000,
  );
}
