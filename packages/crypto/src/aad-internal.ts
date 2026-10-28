// Package-private helpers shared by the AAD builders; never re-export from index.ts.

import { Buffer } from 'node:buffer';

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** The canonical AAD form: flat snake_case record, keys sorted, JSON, UTF-8 bytes. */
export function serializeAadFlat(flat: Record<string, string | number>): Buffer {
  const sorted: Record<string, string | number> = {};
  for (const key of Object.keys(flat).sort()) {
    const value = flat[key];
    if (value !== undefined) sorted[key] = value;
  }
  return Buffer.from(JSON.stringify(sorted), 'utf8');
}
