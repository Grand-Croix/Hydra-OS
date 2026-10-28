export type ValueMap = ReadonlyArray<readonly [string, number]>;

const STRICT_FLOAT_RE =
  /^[+-]?(?:inf(?:inity)?|nan|(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?)$/i;

/** INT32_MIN, the conventional BMC sentinel for "sensor present but no reading". */
const NO_READING_SENTINEL = -2147483648;

export function coerceFloat(value: unknown): number | null {
  if (typeof value === 'boolean') return null;
  let result: number;
  if (typeof value === 'number') {
    result = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    if (!STRICT_FLOAT_RE.test(trimmed)) return null;
    result = Number(trimmed.replace(/_/g, ''));
    if (Number.isNaN(result)) return null;
  } else {
    return null;
  }
  if (Number.isNaN(result) || !Number.isFinite(result)) return null;
  if (result === NO_READING_SENTINEL) return null;
  return result;
}

export function canonicalNumeric(result: number): number {
  return Number(result.toFixed(6));
}

// Unmapped non-numeric readings are dropped, where the exporter publishes 1.0 for any unrecognised
// string — an unknown state reading as OK is a false negative on a metric that alerts fire from.
export function applyValueMap(raw: unknown, valueMap: ValueMap): number | null {
  const numeric = coerceFloat(raw);
  if (numeric !== null) return canonicalNumeric(numeric);
  const text = typeof raw === 'boolean' ? String(raw) : typeof raw === 'string' ? raw : null;
  if (text === null) return null;
  const haystack = text.toLowerCase();
  for (const [needle, mapped] of valueMap) {
    if (haystack.includes(needle)) return mapped;
  }
  return null;
}
