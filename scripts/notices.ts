import { copyFile, mkdir, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';

const destination = Bun.argv[2];
if (!destination) throw new Error('Provide a notices directory.');
await mkdir(destination, { recursive: true });
const seen = new Set<string>();
async function collect(folder: string) {
  const path = await realpath(folder);
  if (seen.has(path)) return;
  seen.add(path);
  const manifest = Bun.file(join(path, 'package.json'));
  const entries = await readdir(path, { withFileTypes: true });
  if (await manifest.exists()) {
    const { name, version } = await manifest.json();
    for (const file of entries)
      if (file.isFile() && /^(LICENSE|LICENCE|COPYING|NOTICE)(?:[._-]|$)/i.test(file.name)) {
        await copyFile(
          join(path, file.name),
          join(destination!, `${name.replaceAll('/', '_')}-${version}-${file.name}`),
        );
      }
  }
  for (const entry of entries) {
    if (
      (entry.isDirectory() || entry.isSymbolicLink()) &&
      (entry.name === 'node_modules' ||
        path.endsWith('node_modules') ||
        path.endsWith('/.bun') ||
        path.split('/').at(-1)?.startsWith('@'))
    ) {
      if (!entry.name.startsWith('.') || entry.name === '.bun') await collect(join(path, entry.name));
    }
  }
}
await collect('node_modules');
