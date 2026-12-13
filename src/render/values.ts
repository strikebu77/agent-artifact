export function formatValue(value: string | number | null, unit?: string, decimals?: number) {
  if (value === null) return '—';
  if (typeof value === 'string') return value;
  const text = decimals === undefined ? String(value) : value.toFixed(decimals);
  return unit ? text + ' ' + unit : text;
}

export function metricValues(data: { value: number; baseline?: number; unit?: string; decimals?: number }) {
  const format = (n: number) => formatValue(n, data.unit, data.decimals);
  const value = format(data.value);
  if (data.baseline === undefined) return { value };
  const rawDelta = data.value - data.baseline;
  const delta =
    data.decimals === undefined ? Number(rawDelta.toPrecision(14)) : Number(rawDelta.toFixed(data.decimals));
  const change = Number.isFinite(delta) ? ' (' + (delta > 0 ? '+' : '') + format(delta) + ')' : '';
  return { value, comparison: format(data.baseline) + ' → ' + value + change };
}
