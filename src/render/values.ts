export function formatValue(value: string | number | null, unit?: string, decimals?: number) {
  if (value === null) return '—';
  if (typeof value === 'string') return value;
  const text = decimals === undefined ? String(value) : value.toFixed(decimals);
  return unit ? text + ' ' + unit : text;
}
