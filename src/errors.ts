import { z } from 'zod';

export class ArtifactError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function validated<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ArtifactError('INVALID_DATA', 'Data does not match the schema.', {
      issues: result.error.issues.map(({ path, code, message }) => ({ path, code, message })),
    });
  }
  return result.data;
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ArtifactError('INVALID_JSON', (error as Error).message);
  }
}
