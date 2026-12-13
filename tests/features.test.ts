import { formatValue } from '../src/render/values.ts';
import { expect, test } from 'bun:test';
import { childrenOf, fields } from '../src/schema.ts';
test('row layout belongs to the renderer', () => {
  expect(fields.row.safeParse({ columns: 2 }).success).toBe(false);
  expect(childrenOf.row).toContain('list');
  for (const type of ['row', 'section', 'compare'] as const) expect(childrenOf.row).not.toContain(type);
});
test('units and precision preserve zero and missing values', () => {
  expect(formatValue(0, 'ms', 1)).toBe('0.0 ms');
  expect(formatValue(null, 'ms')).toBe('—');
});
