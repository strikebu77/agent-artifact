import { Database } from 'bun:sqlite';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ArtifactError, parseJson, validated } from './errors.ts';
import { indexParents, mutate, newDocument, validateDocument } from './document.ts';
import { documentSchema, operationSchema } from './schema.ts';
import type { Document } from './schema.ts';
import { assetPath, cachePath, originalVerifier, stageAsset } from './media.ts';

const manifest = (root: string) => join(root, 'artifact.json');

export async function readDocument(root: string): Promise<Document> {
  const file = Bun.file(manifest(root));
  if (!(await file.exists()))
    throw new ArtifactError('ARTIFACT_NOT_FOUND', 'No artifact.json in this directory.', { path: root });
  return validated(documentSchema, parseJson(await file.text()));
}

export async function atomicFile(path: string, write: (temporary: string) => Promise<void>) {
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await write(temporary);
    const handle = await open(temporary, 'r+');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function writeManifest(root: string, doc: Document) {
  if (doc.removedRevisions && !Object.keys(doc.removedRevisions).length) delete doc.removedRevisions;
  await atomicFile(manifest(root), async (temporary) => {
    await Bun.write(temporary, `${JSON.stringify(doc, null, 2)}\n`);
  });
}

// SQLite supplies the cross-process lock; the portable JSON is still the source of truth.
export async function withArtifactLock<T>(root: string, operation: () => Promise<T>): Promise<T> {
  await mkdir(cachePath(root), { recursive: true });
  const db = new Database(join(cachePath(root), 'lock.sqlite'));
  try {
    const deadline = Date.now() + 5000;
    while (true) {
      try {
        db.exec('BEGIN IMMEDIATE');
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== 'SQLITE_BUSY') throw error;
        if (Date.now() >= deadline)
          throw new ArtifactError('ARTIFACT_BUSY', 'Another process is updating this artifact. Retry.');
        await Bun.sleep(25);
      }
    }
    return await operation();
  } finally {
    // Closing rolls back the empty transaction and releases the writer lock.
    // COMMIT can require an exclusive lock after the files have already been published.
    db.close();
  }
}

export async function createArtifact(root: string, title: string, description?: string, lang?: string) {
  const doc = newDocument(title, description, lang);
  await mkdir(root, { recursive: true });
  return withArtifactLock(root, async () => {
    if (await Bun.file(manifest(root)).exists())
      throw new ArtifactError('ARTIFACT_EXISTS', 'Artifact already exists.', { path: root });
    await writeManifest(root, doc);
    return { id: doc.root, revision: doc.revision };
  });
}

function atOperation(error: unknown, index: number | undefined): never {
  if (error instanceof ArtifactError && index !== undefined) {
    throw new ArtifactError(error.code, error.message, { ...error.details, operation: index + 1 });
  }
  throw error;
}

export async function applyOperations(
  root: string,
  inputs: unknown[],
  input: () => ReadableStream<Uint8Array>,
) {
  if (!inputs.length) throw new ArtifactError('EMPTY_BATCH', 'Provide at least one operation.');
  if (!(await Bun.file(manifest(root)).exists()))
    throw new ArtifactError('ARTIFACT_NOT_FOUND', 'No artifact.json in this directory.', { path: root });
  const operations = inputs.map((value, index) => {
    try {
      return validated(operationSchema, value);
    } catch (error) {
      atOperation(error, index);
    }
  });
  if (operations.filter((op) => op.op === 'import' && op.source === '-').length > 1) {
    throw new ArtifactError('AMBIGUOUS_STDIN', 'Only one media import can read from stdin.');
  }
  const staged = new Map<number, Awaited<ReturnType<typeof stageAsset>>>();
  try {
    // Download and inspect inputs before locking the manifest.
    for (const [index, operation] of operations.entries()) {
      if (operation.op !== 'import') continue;
      try {
        staged.set(index, await stageAsset(root, operation.source, input, operation.id));
      } catch (error) {
        atOperation(error, index);
      }
    }
    return await withArtifactLock(root, async () => {
      const doc = await readDocument(root);
      const parents =
        operations.filter(({ op }) => op === 'move' || op === 'remove').length > 1
          ? indexParents(doc)
          : undefined;
      const previous = new Map<string, number>();
      const results = operations.map((operation, index) => {
        try {
          if (operation.op !== 'import') {
            if (operation.id) previous.set(operation.id, index);
            if ('parent' in operation) previous.set(operation.parent ?? doc.root, index);
            const result = mutate(doc, operation, parents);
            previous.set(result.id, index);
            return result;
          }
          const { asset } = staged.get(index)!;
          if (Object.hasOwn(doc.nodes, asset.id) || Object.hasOwn(doc.assets, asset.id)) {
            throw new ArtifactError('DUPLICATE_ID', 'ID is already in use.', { id: asset.id });
          }
          doc.assets[asset.id] = asset;
          return { id: asset.id, kind: asset.kind, bytes: asset.bytes, durationMs: asset.durationMs };
        } catch (error) {
          atOperation(error, index);
        }
      });
      try {
        validateDocument(doc);
      } catch (error) {
        atOperation(
          error,
          error instanceof ArtifactError ? previous.get(String(error.details.id)) : undefined,
        );
      }
      const added: string[] = [];
      try {
        if (staged.size) await mkdir(join(root, 'assets'), { recursive: true });
        const verify = originalVerifier(root);
        for (const [index, { asset, staging }] of staged) {
          const path = assetPath(root, asset.hash);
          if (await Bun.file(path).exists()) {
            await verify(asset).catch((error) => atOperation(error, index));
            continue;
          }
          await rename(staging, path);
          added.push(path);
        }
        doc.revision++;
        await writeManifest(root, doc);
        return { revision: doc.revision, results };
      } catch (error) {
        await Promise.allSettled(added.map((path) => rm(path, { force: true })));
        throw error;
      }
    });
  } finally {
    await Promise.allSettled([...staged.values()].map(({ staging }) => rm(staging, { force: true })));
  }
}

export function directoryBytes(paths: string[]) {
  return Promise.all(paths.map((path) => stat(path))).then((files) =>
    files.reduce((total, file) => total + file.size, 0),
  );
}
