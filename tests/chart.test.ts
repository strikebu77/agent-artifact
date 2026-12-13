import { expect, test } from 'bun:test';
import { chartSvg } from '../src/render/chart-svg.ts';

function plot(values: number[]) {
  const points = values.map((value) => ({ x: value, y: value }));
  const svg = chartSvg({
    title: 'Times',
    description: 'Data',
    kind: 'line',
    series: [{ name: 'Values', points }],
  });
  expect(svg).not.toMatch(/NaN|Infinity|∞/);
  return Array.from(svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g), ([, x, y]) => [Number(x), Number(y)]);
}

test('a single nanosecond timestamp stays centered on both axes', () => {
  expect(plot([1_700_000_000_000_000_000])).toEqual([[364.5, 149]]);
  expect(plot([Number.MAX_VALUE])).toEqual([[364.5, 149]]);
});

test('finite values at either end of the numeric range produce finite, distinct points', () => {
  for (const pair of [
    [-Number.MAX_VALUE, Number.MAX_VALUE],
    [0, Number.MIN_VALUE],
  ]) {
    expect(plot(pair)).toEqual([
      [75, 275],
      [654, 23],
    ]);
  }
});
