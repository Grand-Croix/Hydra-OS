import { isRecord } from './type-guards';

export const RAM_PARAM_KEYS = ['mem'] as const;

export type RamParamKey = (typeof RAM_PARAM_KEYS)[number];

export type RamParams = Partial<Record<RamParamKey, string>>;

// values land verbatim on the installed kernel cmdline, so each key only accepts a strict value shape
const RAM_PARAM_PATTERNS: Record<RamParamKey, RegExp> = {
  mem: /^[1-9]\d{0,6}[KMGT]$/,
};

export function isRamParams(value: unknown): value is RamParams {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, v]) => {
    const known = RAM_PARAM_KEYS.find((k) => k === key);
    return known !== undefined && typeof v === 'string' && RAM_PARAM_PATTERNS[known].test(v);
  });
}
