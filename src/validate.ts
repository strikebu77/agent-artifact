import { validateDocument } from './document.ts';
import { ArtifactError } from './errors.ts';
import { originalVerifier } from './media.ts';
import { readDocument } from './store.ts';

export async function validateArtifact(root: string) {
  const doc = await readDocument(root);
  const issues: Array<{ code: string; message: string } & Record<string, unknown>> = [];
  validateDocument(doc, true, {
    onIssue: ({ code, message, details }) => issues.push({ code, message, ...details }),
  });

  const verify = originalVerifier(root);
  for (const asset of Object.values(doc.assets)) {
    try {
      await verify(asset);
    } catch (error) {
      if (!(error instanceof ArtifactError)) throw error;
      issues.push({ code: error.code, message: error.message, ...error.details });
    }
  }

  const result = { revision: doc.revision, issues };
  if (issues.length)
    throw new ArtifactError('VALIDATION_FAILED', 'Artifact validation found problems.', result);
  return result;
}
