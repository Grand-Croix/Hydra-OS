import { Buffer } from 'node:buffer';

import { describe, expect, it } from 'vitest';

import { generateEncryptionKey } from '../credentials';

describe('generateEncryptionKey', () => {
  it('emits base64 that decodes to exactly 32 bytes for the spoke at-rest-key contract', () => {
    const key = generateEncryptionKey();
    expect(key).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Buffer.from(key, 'base64').length).toBe(32);
  });

  it('produces a fresh key on each call', () => {
    expect(generateEncryptionKey()).not.toBe(generateEncryptionKey());
  });
});
