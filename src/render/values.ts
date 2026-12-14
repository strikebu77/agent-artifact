export function numberFormats(lang: string) {
  const locales = [lang, 'en'];
  const formats = new Map<string, Intl.NumberFormat>();
  const decimal = new Intl.NumberFormat(locales, { maximumSignificantDigits: 4 });
  const scientific = new Intl.NumberFormat(locales, { maximumSignificantDigits: 4, notation: 'scientific' });

  function tick(value: number) {
    const magnitude = Math.abs(value);
    return (magnitude >= 1e7 || (magnitude > 0 && magnitude < 1e-4) ? scientific : decimal).format(value);
  }

  function formatValue(value: string | number | null, unit?: string, decimals?: number, signed = false) {
    if (value === null) return '—';
    if (typeof value === 'string') return value;
    const magnitude = Math.abs(value);
    const exponential = magnitude >= 1e21 || (decimals === undefined && magnitude > 0 && magnitude < 1e-6);
    const key = `${decimals}/${signed}/${exponential}`;
    let formatter = formats.get(key);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locales, {
        notation: exponential ? 'scientific' : 'standard',
        signDisplay: signed ? 'exceptZero' : 'negative',
        ...(decimals === undefined
          ? { maximumSignificantDigits: 21 }
          : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
      });
      formats.set(key, formatter);
    }
    const text = formatter.format(value);
    return unit ? text + ' ' + unit : text;
  }

  function metricValues(data: { value: number; baseline?: number; unit?: string; decimals?: number }) {
    const format = (n: number, signed = false) => formatValue(n, data.unit, data.decimals, signed);
    const value = format(data.value);
    if (data.baseline === undefined) return { value };
    const raw = data.value - data.baseline;
    const delta = data.decimals === undefined && !Number.isInteger(raw) ? Number(raw.toPrecision(14)) : raw;
    const change = Number.isFinite(delta) ? ' (' + format(delta, true) + ')' : '';
    return { value, comparison: format(data.baseline) + ' → ' + value + change };
  }

  function progress(current: number, total: number) {
    return formatValue(current) + ' / ' + formatValue(total);
  }

  // Two decimal commas in the same point would obscure the boundary between coordinates.
  const pointSeparator = decimal.format(1.5).includes(',') ? ' · ' : ', ';
  return { formatValue, metricValues, progress, tick, pointSeparator };
}
