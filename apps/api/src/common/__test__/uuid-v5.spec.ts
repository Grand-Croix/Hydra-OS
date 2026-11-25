import { describe, expect, it } from 'vitest';

import { uuidv5 } from '../uuid-v5';

const DNS_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('uuidv5', () => {
  it('gives the RFC 4122 name-based id for a known name', () => {
    expect(uuidv5('python.org', DNS_NAMESPACE)).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('gives another id in another namespace', () => {
    expect(uuidv5('python.org', '6ba7b811-9dad-11d1-80b4-00c04fd430c8')).not.toBe(uuidv5('python.org', DNS_NAMESPACE));
  });

  it('refuses a namespace that is not a UUID', () => {
    expect(() => uuidv5('name', 'not-a-uuid')).toThrow(/Invalid namespace UUID/);
  });
});
