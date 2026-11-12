import { readFileSync } from 'node:fs';

// pg trusts its own root list and ignores NODE_EXTRA_CA_CERTS.
export function readExtraCa(): string | undefined {
  const path = process.env.NODE_EXTRA_CA_CERTS?.trim() ?? '';
  if (path === '') return undefined;
  return readFileSync(path, 'utf8');
}
