import { createHash } from 'node:crypto';

/** The stored form of an API key: the way the Better Auth api-key plugin hashes it. */
export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext, 'utf8').digest('base64url');
}
