import type { DocNode } from '../schema.ts';

type XY = [number, number];
type Segment = { kind: 'segment'; a: XY; b: XY; width: number; color: string; dash?: [number, number] };
type Dot = { kind: 'dot'; center: XY; radius: number; color: string };
type Shape = Segment | Dot;
export type Annotation = Extract<DocNode, { type: 'annotation' }>;

const colors = {
  blue: '#2563eb',
  green: '#16a34a',
  amber: '#f59e0b',
  red: '#dc2626',
  white: '#ffffff',
  black: '#111827',
};
const weights = { thin: 2, normal: 3, thick: 5 };
const digits = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const strokes: Record<string, [XY, XY]> = {
  a: [
    [0, 0],
    [1, 0],
  ],
  b: [
    [1, 0],
    [1, 1],
  ],
  c: [
    [1, 1],
    [1, 2],
  ],
  d: [
    [0, 2],
    [1, 2],
  ],
  e: [
    [0, 1],
    [0, 2],
  ],
  f: [
    [0, 0],
    [0, 1],
  ],
  g: [
    [0, 1],
    [1, 1],
  ],
};

function annotationDrawing({ data }: Annotation, width: number, height: number, number: number) {
  const shapes: Shape[] = [];
  const scale = Math.max(0.35, Math.min(width, height) / 550);
  const convert = ([x, y]: XY): XY => [x * width, y * height];
  const { geometry, style } = data;
  const paint = colors[style.color];
  const weight = weights[style.thickness] * scale;
  const halo = style.color === 'black' ? '#ffffff' : '#111827';
  const dashed = style.pattern === 'dashed';
  function segment(a: XY, b: XY, pattern = false) {
    const dash: [number, number] | undefined = pattern ? [weight * 3, weight * 2] : undefined;
    shapes.push(
      { kind: 'segment', a, b, width: weight + 2.4 * scale, color: halo, dash },
      { kind: 'segment', a, b, width: weight, color: paint, dash },
    );
  }
  function dot(center: XY) {
    shapes.push(
      { kind: 'dot', center, radius: weight + 2 * scale, color: halo },
      { kind: 'dot', center, radius: weight, color: paint },
    );
  }
  function end(kind: 'none' | 'arrow' | 'dot', at: XY, other: XY) {
    if (kind === 'dot') dot(at);
    if (kind !== 'arrow') return;
    const angle = Math.atan2(at[1] - other[1], at[0] - other[0]);
    const length = Math.min(weight * 4, Math.hypot(at[0] - other[0], at[1] - other[1]) / 2);
    for (const offset of [-0.5, 0.5]) {
      segment(at, [at[0] - length * Math.cos(angle + offset), at[1] - length * Math.sin(angle + offset)]);
    }
  }
  let anchor: XY;
  if (geometry.shape === 'line') {
    const a = convert(geometry.from);
    const b = convert(geometry.to);
    segment(a, b, dashed);
    end(geometry.startMarker, a, b);
    end(geometry.endMarker, b, a);
    anchor = b;
  } else {
    const [x, y] = convert(geometry.at);
    if (geometry.shape === 'point') dot([x, y]);
    else {
      const right = x + geometry.width * width;
      const bottom = y + geometry.height * height;
      segment([x, y], [right, y], dashed);
      segment([right, y], [right, bottom], dashed);
      segment([right, bottom], [x, bottom], dashed);
      segment([x, bottom], [x, y], dashed);
    }
    anchor = [x, y];
  }
  // Draw the same vector numerals in HTML and raster exports without a font dependency.
  const text = String(number);
  const radius = (8 + 3 * text.length) * scale;
  const center: XY = [
    Math.max(radius, Math.min(width - radius, anchor[0] + radius)),
    Math.max(radius, Math.min(height - radius, anchor[1] - radius)),
  ];
  const badge: Shape[] = [
    { kind: 'dot', center, radius: radius + scale, color: '#ffffff' },
    { kind: 'dot', center, radius, color: '#111827' },
  ];
  const step = 3.8 * scale;
  [...text].forEach((digit, position) => {
    const x = center[0] + (position * 1.7 - (text.length * 1.7 - 0.7) / 2) * step;
    const y = center[1] - step;
    for (const key of digits[Number(digit)]!) {
      const [a, b] = strokes[key]!;
      badge.push({
        kind: 'segment',
        a: [x + a[0] * step, y + a[1] * step],
        b: [x + b[0] * step, y + b[1] * step],
        width: 1.4 * scale,
        color: '#ffffff',
      });
    }
  });
  return { shapes, badge, anchor, center, radius: radius + scale };
}

export function annotationShapes(nodes: Annotation[], width: number, height: number): Shape[] {
  return nodes.flatMap((note, index) => {
    const { shapes, badge } = annotationDrawing(note, width, height, index + 1);
    return [...shapes, ...badge];
  });
}

function svgShapes(shapes: Shape[]) {
  return shapes
    .map((shape) =>
      shape.kind === 'dot'
        ? `<circle cx="${shape.center[0]}" cy="${shape.center[1]}" r="${shape.radius}" fill="${shape.color}"/>`
        : `<line x1="${shape.a[0]}" y1="${shape.a[1]}" x2="${shape.b[0]}" y2="${shape.b[1]}" stroke="${shape.color}" stroke-width="${shape.width}"${shape.dash ? ` stroke-dasharray="${shape.dash.join(' ')}"` : ''} stroke-linecap="round"/>`,
    )
    .join('');
}
export function overlaySvg(notes: Annotation[], width: number, height: number) {
  const body = notes
    .map((note, index) => {
      const { shapes, badge, anchor, center, radius } = annotationDrawing(note, width, height, index + 1);
      return `<g data-note="${note.id}">${svgShapes(shapes)}<g data-badge="${[...anchor, ...center, radius].join(' ')}">${svgShapes(badge)}</g></g>`;
    })
    .join('');
  return `<svg class="annotation-overlay" viewBox="0 0 ${width} ${height}" aria-hidden="true">${body}</svg>`;
}

export function rasterOverlay(shapes: Shape[], width: number, height: number) {
  const pixels = new Uint8Array(width * height * 4);
  for (const item of shapes) {
    const a = item.kind === 'dot' ? item.center : item.a;
    const b = item.kind === 'dot' ? a : item.b;
    const radius = item.kind === 'dot' ? item.radius : item.width / 2;
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const squared = dx * dx + dy * dy;
    const length = Math.sqrt(squared);
    const rgb = Number.parseInt(item.color.slice(1), 16);
    for (
      let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - radius));
      y < Math.min(height, Math.ceil(Math.max(a[1], b[1]) + radius));
      y++
    ) {
      for (
        let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - radius));
        x < Math.min(width, Math.ceil(Math.max(a[0], b[0]) + radius));
        x++
      ) {
        const t = squared
          ? Math.min(1, Math.max(0, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / squared))
          : 0;
        if (
          item.kind === 'segment' &&
          item.dash &&
          (t * length) % (item.dash[0] + item.dash[1]) > item.dash[0]
        )
          continue;
        if (Math.hypot(x + 0.5 - a[0] - t * dx, y + 0.5 - a[1] - t * dy) > radius) continue;
        const offset = (y * width + x) * 4;
        pixels[offset] = rgb >> 16;
        pixels[offset + 1] = (rgb >> 8) & 255;
        pixels[offset + 2] = rgb & 255;
        pixels[offset + 3] = 255;
      }
    }
  }
  return pixels;
}
