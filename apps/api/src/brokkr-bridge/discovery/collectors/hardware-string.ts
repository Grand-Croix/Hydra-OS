import { z } from 'zod';

const GARBAGE_SUBSTRINGS = ['to be filled', 'default string', 'not specified', 'chassis asset tag'];
const GARBAGE_EXACT = new Set(['unknown', 'na', 'n/a', 'none', '0', '00000000']);

// Twin of apps/bridge/src/device-record/identifier-kinds.ts so hub and spoke agree on what is BIOS filler; keep the two lists identical.
const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /^to be filled/i,
  /^default string$/i,
  /^not applicable$/i,
  /^not specified$/i,
  /^unknown$/i,
  /^none$/i,
  /^0+$/,
  /^0123456789/,
  /^system (serial number|manufacturer|product name|version|sku number)$/i,
  /^free form asset tag$/i,
  /^chassis asset tag$/i,
];

const PLACEHOLDER_EXACT: ReadonlySet<string> = new Set(['na', 'n/a']);

export function isHardwarePlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_EXACT.has(trimmed.toLowerCase())) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function hardwareString() {
  return z
    .string()
    .nullish()
    .transform((raw): string | null => {
      if (raw == null) return null;
      const trimmed = raw.trim();
      if (trimmed.length === 0) return null;
      const lower = trimmed.toLowerCase();
      if (GARBAGE_EXACT.has(lower) || isHardwarePlaceholder(trimmed)) return null;
      for (const fragment of GARBAGE_SUBSTRINGS) {
        if (lower.includes(fragment)) return null;
      }
      return trimmed;
    });
}
