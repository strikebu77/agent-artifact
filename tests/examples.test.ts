import { expect, test } from 'bun:test';
import { readdir, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { artifactCli, directory } from './helpers.ts';
import { operationSchema } from '../src/schema.ts';

const repo = resolve(import.meta.dir, '..');
const examples = join(repo, 'examples');
const entries = await readdir(examples, { withFileTypes: true });
for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const id = entry.name;
  test(
    'documented ' + id + ' batch validates and exports',
    async () => {
      const folder = await directory();
      try {
        const client = artifactCli(folder);
        const base = join(examples, id);
        const readme = await Bun.file(join(base, 'README.md')).text();
        const title = readme.split('\n')[0]!.slice(2);
        expect(readme).toContain('[Offline preview](artifact.html)');
        expect(readme).toContain(`artifact create ${id} --title "${title}"`);
        const operations = operationSchema.array().parse(await Bun.file(join(base, 'apply.json')).json());
        for (const op of operations) if (op.op === 'import') op.source = resolve(repo, op.source);
        await client.ok(['create', id, '--title', title]);
        await client.ok(['apply', id, '--input', '-'], JSON.stringify(operations));
        await client.ok(['validate', id]);
        const out = join(folder, '.artifacts', id, 'exports', 'artifact.html');
        expect(await client.ok(['export', id, '--format', 'html'])).toMatchObject({ path: out });
        const md = await client.markdown(id);
        expect(await Bun.file(md.entry).text()).toContain('# ' + title);
        for (const file of [out, join(base, 'artifact.html')]) {
          const html = await Bun.file(file).text();
          expect(html.includes('<title>' + title + '</title>')).toBe(true);
          for (const op of operations)
            if (op.op === 'add' && op.id) expect(html.includes('id="node:' + op.id + '"')).toBe(true);
        }
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
    30000,
  );
}
