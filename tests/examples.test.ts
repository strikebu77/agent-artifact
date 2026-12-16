import { expect, test } from 'bun:test';
import { readdir, rm, symlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { directory } from './helpers.ts';
import { readDocument } from '../src/store.ts';

const repo = resolve(import.meta.dir, '..');
const examples = join(repo, 'examples');
const entries = await readdir(examples, { withFileTypes: true });
const reports = entries
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => ({ id: name, base: join(examples, name) }));
reports.push({ id: 'size-review', base: repo });

for (const { id, base } of reports) {
  test(
    'documented ' + id + ' commands validate and export',
    async () => {
      const folder = await directory();
      try {
        for (const dir of ['examples', 'demo']) await symlink(join(repo, dir), join(folder, dir));
        const readme = await Bun.file(join(base, 'README.md')).text();
        const title = base === repo ? 'Export size review' : readme.split('\n')[0]!.slice(2);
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
        const html = await Bun.file(join(root, 'exports/artifact.html')).text();
        expect(html.includes('<title>' + title + '</title>')).toBe(true);
        const anchors = new Set(Array.from(html.matchAll(/\bid="node:([^"]+)"/g), (match) => match[1]));
        expect(anchors).toEqual(new Set(Object.keys(doc.nodes)));
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
    30000,
  );
}
