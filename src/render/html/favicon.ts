import { createHash } from 'node:crypto';
import type { Document } from '../../schema.ts';

const gridSize = 9;
const cellsPerSide = 3;
const gap = 0.375;
const cellSize = (gridSize - (cellsPerSide - 1) * gap) / cellsPerSide;
const step = cellSize + gap;
const radius = cellSize / 2;

const colors = ['#52d9ff', '#779cff', '#bca0ff', '#ff83bd', '#ff826b', '#ffd264', '#63edb3', '#baeb70'];
const shapes = [
  `rect width="${cellSize}" height="${cellSize}"`,
  `circle cx="${radius}" cy="${radius}" r="${radius}"`,
];

export function renderReportIcon(doc: Document) {
  const hash = createHash('sha256').update(JSON.stringify(doc)).digest();
  const svg = [
    `<svg class="report-icon" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${gridSize} ${gridSize}">`,
    `<rect width="${gridSize}" height="${gridSize}" fill="#000"/>`,
  ];
  for (const [index, byte] of hash.subarray(0, cellsPerSide ** 2).entries()) {
    const x = (index % cellsPerSide) * step;
    const y = Math.floor(index / cellsPerSide) * step;
    const color = colors[byte % colors.length];
    const shape = shapes[Math.floor(byte / colors.length) % shapes.length];
    svg.push(
      `<g transform="translate(${x} ${y})" fill="${color}"><${shape} fill="transparent"/><${shape} class="report-icon-shape"/></g>`,
    );
  }
  svg.push('</svg>');
  return svg.join('');
}
