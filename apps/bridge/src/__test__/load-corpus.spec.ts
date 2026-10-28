import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { loadCorpus, parseCorpus } from './load-corpus.js';

interface PrivilegeCorpus {
  version: string;
  denied_vectors: unknown[];
}

const IPMI_SHA256 = '45caedb2c6584717b9d403eaa723db13bcb49414cff49d7c8a40fa0cbf838973';

function synthetic(doc: unknown): { bytes: Buffer; sha256: string } {
  const bytes = Buffer.from(JSON.stringify(doc), 'utf8');
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

describe('loadCorpus', () => {
  it('returns the parsed document when the pin matches', () => {
    const corpus = loadCorpus<PrivilegeCorpus>({
      name: 'ipmi-privilege-fallback-v1',
      sha256: IPMI_SHA256,
      minVectors: { denied_vectors: 20 },
    });

    expect(corpus.version).toBe('ipmi-privilege-fallback-v1');
    expect(corpus.denied_vectors).toHaveLength(20);
  });

  it('throws naming the file and both digests when the bytes do not match the pinned sha256', () => {
    const wrong = '0'.repeat(64);

    expect(() => loadCorpus({ name: 'ipmi-privilege-fallback-v1', sha256: wrong, minVectors: {} })).toThrow(
      `corpus ipmi-privilege-fallback-v1: ipmi-privilege-fallback-v1.json sha256 mismatch: expected ${wrong}, got ${IPMI_SHA256}`,
    );
  });

  it('refuses a name that is not a versioned corpus stem', () => {
    for (const name of ['../package', 'atom-envelope', 'Atom-Envelope-v1', 'atom-envelope-v1.json']) {
      expect(() => loadCorpus({ name, sha256: IPMI_SHA256, minVectors: {} })).toThrow(
        `corpus ${name}: invalid corpus name`,
      );
    }
  });
});

describe('parseCorpus', () => {
  it('throws when the corpus version differs from its name', () => {
    const { bytes, sha256 } = synthetic({ version: 'other-v1', vectors: [] });

    expect(() => parseCorpus(bytes, { name: 'synthetic-v1', sha256, minVectors: {} })).toThrow(
      'corpus synthetic-v1: version mismatch: expected synthetic-v1, got "other-v1"',
    );
  });

  it('throws when a floored section has fewer vectors than its floor', () => {
    const { bytes, sha256 } = synthetic({ version: 'synthetic-v1', vectors: [1] });

    expect(() => parseCorpus(bytes, { name: 'synthetic-v1', sha256, minVectors: { vectors: 2 } })).toThrow(
      'corpus synthetic-v1: section vectors has 1 vectors, below the floor of 2',
    );
  });

  it('accepts a floored section whose length equals its floor', () => {
    const { bytes, sha256 } = synthetic({ version: 'synthetic-v1', vectors: [1, 2] });

    expect(parseCorpus(bytes, { name: 'synthetic-v1', sha256, minVectors: { vectors: 2 } })).toEqual({
      version: 'synthetic-v1',
      vectors: [1, 2],
    });
  });

  it('throws when a floored section is missing or not an array', () => {
    for (const doc of [{ version: 'synthetic-v1' }, { version: 'synthetic-v1', vectors: { a: 1 } }]) {
      const { bytes, sha256 } = synthetic(doc);

      expect(() => parseCorpus(bytes, { name: 'synthetic-v1', sha256, minVectors: { vectors: 1 } })).toThrow(
        'corpus synthetic-v1: section vectors is missing / not an array (floor 1)',
      );
    }
  });

  it('checks the sha256 before parsing so unverified bytes are never decoded', () => {
    const bytes = Buffer.from('{ not json', 'utf8');

    expect(() => parseCorpus(bytes, { name: 'synthetic-v1', sha256: '0'.repeat(64), minVectors: {} })).toThrow(
      /^corpus synthetic-v1: synthetic-v1\.json sha256 mismatch/,
    );
  });
});
