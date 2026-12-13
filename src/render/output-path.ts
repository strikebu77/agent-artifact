import { lstat, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { ArtifactError } from '../errors.ts';

function missing(error: NodeJS.ErrnoException) {
  if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
}

// Resolve aliases even when the last few directories have yet to be created.
async function canonical(path: string): Promise<string> {
  const found = await realpath(path).catch(missing);
  if (found) return found;
  const parent = dirname(path);
  if (parent === path) return path;
  return join(await canonical(parent), basename(path));
}

export async function checkOutputPath(root: string, path: string, format: 'html' | 'md') {
  const invalid = () => {
    throw new ArtifactError('INVALID_OUTPUT', 'Output must not overwrite the source document or its media.', {
      path,
    });
  };
  const source = resolve(root);
  const names = ['artifact.json', 'assets', '.artifact-cache'];
  const reserved = names.map((name) => join(source, name));
  const contains = (base: string, target: string) => target === base || target.startsWith(base + sep);
  if (path === source || reserved.some((base) => contains(base, path))) invalid();

  const [physicalRoot, output, protectedPaths] = await Promise.all([
    canonical(source),
    canonical(path),
    Promise.all(reserved.map(canonical)),
  ]);
  if (output === physicalRoot || protectedPaths.some((base) => contains(base, output))) invalid();

  // realpath cannot recover the spelling of a directory that does not exist yet.
  // Use the existing manifest to check case sensitivity without creating a probe file.
  const first = relative(physicalRoot, output).split(sep, 1)[0]!;
  if (
    names.includes(first.toLowerCase()) &&
    (await realpath(join(source, 'ARTIFACT.JSON')).catch(missing)) === protectedPaths[0]
  )
    invalid();

  const existing = await stat(path, { bigint: true }).catch(missing);
  if (existing?.isFile()) {
    const manifest = await stat(join(source, 'artifact.json'), { bigint: true });
    if (existing.dev === manifest.dev && existing.ino === manifest.ino) invalid();
  }
  // Markdown merges into an existing bundle. Never follow a redirected assets directory.
  if (format === 'md' && (await lstat(join(path, 'assets')).catch(missing))?.isSymbolicLink()) invalid();
}
