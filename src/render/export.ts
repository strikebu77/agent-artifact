import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { ArtifactError } from '../errors.ts';
import { nodeAt } from '../document.ts';
import { atomicFile, directoryBytes, readDocument } from '../store.ts';
import { renderContext } from './context.ts';

function checkSize(bytes: number, limit?: number) {
  if (limit !== undefined && bytes > limit) {
    throw new ArtifactError('EXPORT_TOO_LARGE', 'Output exceeds the requested byte limit.', { bytes, limit });
  }
}

async function writeParts(path: string, parts: AsyncIterable<string>, limit?: number) {
  const writer = Bun.file(path).writer({ highWaterMark: 64 * 1024 });
  let bytes = 0;
  try {
    for await (const part of parts) {
      bytes += Buffer.byteLength(part);
      checkSize(bytes, limit);
      writer.write(part);
    }
  } finally {
    await writer.end();
  }
  return bytes;
}

export async function exportArtifact(root: string, format: 'html' | 'md', out: string, limit?: number) {
  const path = resolve(out);
  const destination = relative(resolve(root), path).split('/')[0];
  if (['', 'artifact.json', 'assets', '.artifact-cache'].includes(destination ?? '')) {
    throw new ArtifactError('INVALID_OUTPUT', 'Output must not overwrite the source document or its media.', {
      path,
    });
  }
  const doc = await readDocument(root);
  const context = renderContext(root, doc, format);
  await mkdir(dirname(path), { recursive: true });
  if (format === 'html') {
    const { renderHtml } = await import('./html/page.ts');
    let bytes = 0;
    await atomicFile(path, async (temporary) => {
      bytes = await writeParts(temporary, renderHtml(context), limit);
    });
    return { format, path, bytes, revision: doc.revision };
  }

  const [{ markdown }, { markdownAssets }] = await Promise.all([
    import('./markdown.ts'),
    import('./markdown-assets.ts'),
  ]);
  const staging = `${path}.${crypto.randomUUID()}.tmp`;
  const assets = markdownAssets(root, staging);
  const entry = join(staging, 'index.md');
  try {
    await mkdir(join(staging, 'assets'), { recursive: true });
    const textBytes = await writeParts(
      entry,
      markdown({ ...context, assets }, nodeAt(doc, doc.root), 1),
      limit,
    );
    const bytes = textBytes + (await directoryBytes([...assets.files].map((file) => join(staging, file))));
    checkSize(bytes, limit);
    const existing = await stat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (!existing) await rename(staging, path);
    else {
      if (!existing.isDirectory())
        throw new ArtifactError('INVALID_OUTPUT', 'Markdown output must be a directory.', { path });
      await mkdir(join(path, 'assets'), { recursive: true });
      for (const file of assets.files) {
        const destination = join(path, file);
        await atomicFile(destination, (temporary) => copyFile(join(staging, file), temporary));
      }
      await atomicFile(join(path, 'index.md'), (temporary) => copyFile(entry, temporary));
    }
    return { format, path, entry: join(path, 'index.md'), bytes, revision: doc.revision };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
