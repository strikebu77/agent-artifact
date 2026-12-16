import { Database } from 'bun:sqlite';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { ArtifactError, parseJson, validated } from './errors.ts';
import { mutate, newDocument, validateDocument, type NodeEdit } from './document.ts';
import { documentSchema, id as identifier } from './schema.ts';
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

type Edit =
  | Exclude<NodeEdit, { op: 'add' }>
  | (Extract<NodeEdit, { op: 'add' }> & { source?: string })
  | { op: 'import'; source: string; id?: string };

export async function editArtifact(root: string, edit: Edit, input: () => ReadableStream<Uint8Array>) {
  if (!(await Bun.file(manifest(root)).exists()))
    throw new ArtifactError('ARTIFACT_NOT_FOUND', 'No artifact.json in this directory.', { path: root });

  // Inspect media before acquiring the writer lock. An image or video and its
  // original are published in one manifest revision.
  const source = 'source' in edit ? edit.source : undefined;
  const assetId = edit.op === 'import' && edit.id !== undefined ? validated(identifier, edit.id) : undefined;
  const staged = source !== undefined ? await stageAsset(root, source, input, assetId) : undefined;
  try {
    return await withArtifactLock(root, async () => {
      const doc = await readDocument(root);
      const asset = staged?.asset;
      if (asset) {
        if (Object.hasOwn(doc.nodes, asset.id) || Object.hasOwn(doc.assets, asset.id))
          throw new ArtifactError('DUPLICATE_ID', 'ID is already in use.', { id: asset.id });
        doc.assets[asset.id] = asset;
      }
      const node =
        edit.op === 'import'
          ? undefined
          : mutate(
              doc,
              edit.op === 'add' && asset ? { ...edit, data: { ...edit.data, asset: asset.id } } : edit,
            );
      validateDocument(doc);
      let added: string | undefined;
      if (staged) {
        const path = assetPath(root, staged.asset.hash);
        if (await Bun.file(path).exists()) await originalVerifier(root)(staged.asset);
        else {
          await mkdir(join(root, 'assets'), { recursive: true });
          await rename(staged.staging, path);
          added = path;
        }
      }
      try {
        doc.revision++;
        await writeManifest(root, doc);
      } catch (error) {
        if (added) await rm(added, { force: true });
        throw error;
      }
      return {
        revision: doc.revision,
        node,
        asset: asset && { id: asset.id, kind: asset.kind, bytes: asset.bytes, durationMs: asset.durationMs },
      };
    });
  } finally {
    if (staged) await rm(staged.staging, { force: true });
  }
}

export function directoryBytes(paths: string[]) {
  return Promise.all(paths.map((path) => stat(path))).then((files) =>
    files.reduce((total, file) => total + file.size, 0),
  );
}
