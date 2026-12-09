import { mkdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { ArtifactError } from './errors.ts';
import { atomicFile } from './store.ts';

const configSchema = z.object({ artifactsDir: z.string().refine(isAbsolute) });

function configPath() {
  const configHome = process.env.XDG_CONFIG_HOME;
  const directory = configHome && isAbsolute(configHome) ? configHome : join(homedir(), '.config');
  return join(directory, 'agent-artifact', 'config.json');
}

function ignoreMissing(error: NodeJS.ErrnoException) {
  if (error.code !== 'ENOENT') throw error;
}

async function configuredDirectory() {
  const path = configPath();
  const text = await readFile(path, 'utf8').catch(ignoreMissing);
  if (text === undefined) return;
  try {
    return configSchema.parse(JSON.parse(text)).artifactsDir;
  } catch {
    throw new ArtifactError('INVALID_CONFIG', 'Expected an absolute artifactsDir in the configuration.', {
      path,
    });
  }
}

async function projectDirectory(cwd: string) {
  let directory = cwd;
  while (true) {
    // Worktrees and submodules have a .git file.
    const marker = await stat(join(directory, '.git')).catch(ignoreMissing);
    if (marker?.isDirectory() || marker?.isFile()) return directory;
    const parent = dirname(directory);
    if (parent === directory) return cwd;
    directory = parent;
  }
}

export async function artifactDirectory(id: string) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new ArtifactError('INVALID_ARGUMENT', 'Artifact IDs use lowercase letters, digits and hyphens.', {
      id,
    });
  }
  const directory =
    (await configuredDirectory()) ?? join(await projectDirectory(process.cwd()), '.artifacts');
  return join(directory, id);
}

export async function setArtifactsDirectory(value: string) {
  if (!value.trim() || value.includes('\0')) {
    throw new ArtifactError('INVALID_ARGUMENT', 'artifacts-dir requires a directory path.');
  }
  const artifactsDir =
    value === '~' || value.startsWith('~/') ? join(homedir(), value.slice(1)) : resolve(value);
  const path = configPath();
  await mkdir(dirname(path), { recursive: true });
  await atomicFile(path, async (temporary) => {
    await Bun.write(temporary, `${JSON.stringify({ artifactsDir }, null, 2)}\n`);
  });
  return { artifactsDir };
}
