import { copyFile, mkdir, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const packageInfo = z.object({ name: z.string().min(1), version: z.string().min(1) });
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
  const notices = entries.filter(
    (file) => file.isFile() && /^(LICENSE|LICENCE|COPYING|NOTICE)(?:[._-]|$)/i.test(file.name),
  );
  if (notices.length && (await manifest.exists())) {
    const info = packageInfo.safeParse(await manifest.json());
    if (!info.success) throw new Error(`Missing package name or version in ${manifest.name}`);
    const { name, version } = info.data;
    for (const file of notices) {
      const notice = `${name}-${version}-${file.name}`.replaceAll('/', '_');
      await copyFile(join(path, file.name), join(destination!, notice));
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
