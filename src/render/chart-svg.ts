import { formatValue } from './values.ts';
import { escape } from '../content.ts';
import type { DocNode } from '../schema.ts';

const defaultTheme = {
  ink: '#18243a',
  grid: '#dde4ef',
  surface: '#ffffff',
  series: ['#2563eb', '#dc2626', '#047857', '#7c3aed', '#b45309', '#0e7490'],
  legendRadius: 2,
};
const width = 680,
  height = 340;
const color = (theme: typeof defaultTheme, index: number) => theme.series[index % theme.series.length]!;
const label = (x: number, y: number, text: string, anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="12">${escape(text)}</text>`;
const decimal = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 });
const scientific = new Intl.NumberFormat('en', { maximumSignificantDigits: 4, notation: 'scientific' });
function tick(value: number) {
  const magnitude = Math.abs(value);
  return (magnitude >= 1e7 || (magnitude > 0 && magnitude < 1e-4) ? scientific : decimal).format(value);
}
type Chart = Extract<DocNode, { type: 'chart' }>['data'];

function pie(chart: Chart, theme: typeof defaultTheme): string {
  const points = chart.series[0]?.points.filter((point) => point.y !== null && point.y > 0) ?? [];
  const max = points.reduce((largest, point) => Math.max(largest, point.y!), 0);
  const total = points.reduce((sum, point) => sum + point.y! / max, 0);
  let angle = -Math.PI / 2;
  return points
    .map((point, index) => {
      const next = angle + (point.y! / max / total) * Math.PI * 2;
      const start = `${width / 2 + 125 * Math.cos(angle)} ${height / 2 + 125 * Math.sin(angle)}`;
      const end = `${width / 2 + 125 * Math.cos(next)} ${height / 2 + 125 * Math.sin(next)}`;
      const shape =
        points.length === 1
          ? `<circle cx="${width / 2}" cy="${height / 2}" r="125"`
          : `<path d="M ${width / 2} ${height / 2} L ${start} A 125 125 0 ${next - angle > Math.PI ? 1 : 0} 1 ${end} Z"`;
      angle = next;
      return `${shape} data-series="${index}" fill="${color(theme, index)}" stroke="${theme.surface}" stroke-width="2"><title>${escape(String(point.x))}: ${escape(formatValue(point.y, chart.unit, chart.decimals))}</title>${points.length === 1 ? '</circle>' : '</path>'}`;
    })
    .join('');
}

function extent(values: number[], includeZero = false): [number, number] {
  let low = includeZero ? 0 : Infinity;
  let high = includeZero ? 0 : -Infinity;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return [low, high];
}

function fraction(value: number, low: number, high: number) {
  if (low === high) return 0.5;
  const span = high - low;
  // Only halve the inputs if subtraction overflows. Halving tiny values can collapse the range.
  return Number.isFinite(span) ? (value - low) / span : (value / 2 - low / 2) / (high / 2 - low / 2);
}

function numericTicks(low: number, high: number) {
  if (low === high) return [low];
  const values = [0, 0.25, 0.5, 0.75, 1].map((t) => low * (1 - t) + high * t);
  return [...new Set(values)];
}

function cartesian(chart: Chart, theme: typeof defaultTheme): string {
  const left = 75,
    right = 26,
    top = 23,
    bottom = 65;
  const w = width - left - right,
    h = height - top - bottom;
  const points = chart.series.flatMap((series) => series.points);
  const categorical = chart.kind === 'bar' || points.some((point) => typeof point.x === 'string');
  const keys = [...new Set(points.map((point) => point.x))];
  const slots = new Map(keys.map((key, index) => [key, index]));
  const [xMin, xMax] = categorical ? [0, 1] : extent(points.map((point) => Number(point.x)));
  const thresholds = chart.thresholds ?? [];
  const [yMin, yMax] = extent(
    points.flatMap((point) => (point.y === null ? [] : [point.y])).concat(thresholds.map((t) => t.value)),
    chart.kind === 'bar' || chart.kind === 'area',
  );
  const x = (value: string | number) =>
    left + (categorical ? (slots.get(value)! + 0.5) / keys.length : fraction(Number(value), xMin, xMax)) * w;
  const y = (value: number) => top + (1 - fraction(value, yMin, yMax)) * h;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    `<path d="M ${x1} ${y1} L ${x2} ${y2}" stroke="${theme.grid}" fill="none"/>`;
  const grid = numericTicks(yMin, yMax)
    .map((value) => {
      return line(left, y(value), left + w, y(value)) + label(left - 8, y(value) + 4, tick(value), 'end');
    })
    .join('');
  const ticks = categorical
    ? keys.filter((_, i) => i % Math.max(1, Math.ceil(keys.length / 7)) === 0)
    : keys.length <= 7 && keys.every(Number.isSafeInteger) && xMax - xMin === keys.length - 1
      ? [...keys].sort((a, b) => Number(a) - Number(b))
      : numericTicks(xMin, xMax);
  const xLabels = ticks
    .map((value) =>
      label(x(value), top + h + 29, typeof value === 'string' ? value.slice(0, 18) : tick(value)),
    )
    .join('');
  const series = chart.series
    .map((series, index) => {
      const fill = color(theme, index);
      const groupWidth = (w / keys.length) * 0.78;
      const barWidth = groupWidth / chart.series.length;
      const ordered = categorical
        ? [...series.points].sort((a, b) => slots.get(a.x)! - slots.get(b.x)!)
        : [...series.points].sort((a, b) => Number(a.x) - Number(b.x));
      if (chart.kind === 'line' || chart.kind === 'area') {
        let open = false;
        let path = '',
          area = '',
          last = 0;
        for (const point of ordered) {
          if (point.y === null) {
            if (open) area += `L ${last} ${y(0)} Z `;
            open = false;
            continue;
          }
          last = x(point.x);
          if (!open) area += `M ${last} ${y(0)} `;
          area += `L ${last} ${y(point.y)} `;
          path += `${open ? 'L' : 'M'} ${x(point.x)} ${y(point.y)} `;
          open = true;
        }
        if (open) area += `L ${last} ${y(0)} Z`;
        return (
          (chart.kind === 'area' ? `<path d="${area}" fill="${fill}" fill-opacity="0.2"/>` : '') +
          `<path d="${path}" fill="none" stroke="${fill}" stroke-width="2.5"/>` +
          ordered
            .map((point) =>
              point.y === null
                ? ''
                : `<circle cx="${x(point.x)}" cy="${y(point.y)}" r="3" fill="${fill}"><title>${escape(`${series.name}: ${point.x}, ${formatValue(point.y, chart.unit, chart.decimals)}`)}</title></circle>`,
            )
            .join('')
        );
      }
      return ordered
        .map((point) => {
          if (point.y === null) return '';
          const title = `<title>${escape(`${series.name}: ${point.x}, ${formatValue(point.y, chart.unit, chart.decimals)}`)}</title>`;
          if (chart.kind === 'scatter')
            return `<circle cx="${x(point.x)}" cy="${y(point.y)}" r="4" fill="${fill}">${title}</circle>`;
          const offset = x(point.x) - groupWidth / 2 + index * barWidth;
          return `<rect x="${offset}" y="${Math.min(y(0), y(point.y))}" width="${Math.max(0.5, barWidth - 1)}" height="${Math.abs(y(point.y) - y(0))}" fill="${fill}">${title}</rect>`;
        })
        .join('');
    })
    .map((body, index) => `<g data-series="${index}">${body}</g>`)
    .join('');
  return (
    grid +
    xLabels +
    series +
    thresholds
      .map(
        (t) =>
          `<path d="M ${left} ${y(t.value)} h ${w}" stroke="${theme.ink}" stroke-dasharray="6 4"/>${label(left + w, y(t.value) - 5, t.label + ' ' + formatValue(t.value, chart.unit, chart.decimals), 'end')}`,
      )
      .join('') +
    (chart.xLabel ? label(left + w / 2, height - 7, chart.xLabel) : '') +
    (chart.yLabel
      ? `<g transform="translate(-36 0) rotate(-90 15 ${top + h / 2})">${label(15, top + h / 2, chart.yLabel)}</g>`
      : '')
  );
}

export function chartSvg(chart: Chart, theme = defaultTheme) {
  const hasData = chart.series.some((series) =>
    series.points.some(
      (point) => point.y !== null && ((chart.kind !== 'pie' && chart.kind !== 'donut') || point.y > 0),
    ),
  );
  const body = !hasData
    ? label(width / 2, height / 2, 'No data')
    : chart.kind === 'pie' || chart.kind === 'donut'
      ? pie(chart, theme) +
        (chart.kind === 'donut'
          ? `<circle cx="${width / 2}" cy="${height / 2}" r="70" fill="${theme.surface}"/>`
          : '')
      : cartesian(chart, theme);
  const entries = hasData ? chartLegend(chart, theme) : [];
  const totalHeight = height + 40 + Math.ceil(entries.length / 2) * 36;
  const legend = entries
    .map((item, index) => {
      const x = 25 + (index % 2) * 330;
      const y = height + 30 + Math.floor(index / 2) * 36;
      return `<g data-legend="${index}" aria-label="${escape(item.name)}"><rect x="${x}" y="${y}" width="11" height="11" rx="${theme.legendRadius}" fill="${item.color}"/>${label(x + 16, y + 10, item.name.slice(0, 21), 'start')}</g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" viewBox="-50 -10 ${width + 80} ${totalHeight}" font-family="system-ui,sans-serif" fill="${theme.ink}"><title>${escape(chart.title)}</title><desc>${escape(chart.description)}</desc><rect x="-50" y="-10" width="100%" height="100%" fill="${theme.surface}"/>${body}${legend}</svg>`;
}

function chartLegend(chart: Chart, theme: typeof defaultTheme) {
  const names =
    chart.kind === 'pie' || chart.kind === 'donut'
      ? (chart.series[0]?.points
          .filter((point) => point.y !== null && point.y > 0)
          .map((point) => String(point.x)) ?? [])
      : chart.series.map((series) => series.name);
  return names.map((name, index) => ({ name, color: color(theme, index) }));
}
