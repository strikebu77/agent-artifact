import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { validateDocument } from './document.ts';
import { ArtifactError } from './errors.ts';
import { assetPath } from './media.ts';
import { readDocument } from './store.ts';

export async function validateArtifact(root: string) {
  const doc = await readDocument(root);
  const issues: Array<{ code: string; message: string } & Record<string, unknown>> = [];
  validateDocument(doc, true, {
    onIssue: ({ code, message, details }) => issues.push({ code, message, ...details }),
  });

  for (const { id, hash, name } of Object.values(doc.assets)) {
    const path = assetPath(root, hash);
    try {
      if ((await stat(path)).isFile()) {
        await access(path, constants.R_OK);
        continue;
      }
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        issues.push({ code: 'ASSET_UNREADABLE', message: (error as Error).message, id, name, path });
        continue;
      }
    }
    issues.push({ code: 'ASSET_MISSING', message: 'Original media is missing.', id, name, path });
  }

  const result = { revision: doc.revision, issues };
  if (issues.length)
    throw new ArtifactError('VALIDATION_FAILED', 'Artifact validation found problems.', result);
  return result;
}
