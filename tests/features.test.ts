import { expect, test } from 'bun:test';
import { childrenOf, fields } from '../src/schema.ts';
test('row layout belongs to the renderer', () => {
  expect(fields.row.safeParse({ columns: 2 }).success).toBe(false);
  expect(childrenOf.row).toContain('list');
  for (const type of ['row', 'section', 'compare'] as const) expect(childrenOf.row).not.toContain(type);
});
