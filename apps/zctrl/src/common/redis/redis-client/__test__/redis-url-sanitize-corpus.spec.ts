import { describe, expect, it } from 'vitest';

import type { CorpusDocument } from '../../../../__test__/load-corpus.js';
import { loadCorpus } from '../../../../__test__/load-corpus.js';
import { sanitizeRedisUrl } from '../url-sanitize.js';

interface RedisUrlSanitizeCorpus extends CorpusDocument {
  readonly vectors: readonly { readonly name: string; readonly input: string; readonly expected: string }[];
}

const corpus = loadCorpus<RedisUrlSanitizeCorpus>({
  name: 'redis-url-sanitize-v1',
  sha256: '58a64a0232cad6c15a8dbe3cf83409ad146744ec2213f08e395ca7db50933a02',
  minVectors: { vectors: 23 },
});

describe('sanitizeRedisUrl matches the python redis-url-sanitize-v1 corpus', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    expect(sanitizeRedisUrl(v.input)).toBe(v.expected);
  });
});
