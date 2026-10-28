import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { isRecord } from '@repo/utils';

export interface CorpusDocument {
  readonly version: string;
}

export interface CorpusPin {
  readonly name: string;
  readonly sha256: string;
  readonly minVectors: Readonly<Record<string, number>>;
}

const CORPUS_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*-v\d+$/;

function fail(pin: CorpusPin, message: string): never {
  throw new Error(`corpus ${pin.name}: ${message}`);
}

function assertName(pin: CorpusPin): void {
  if (!CORPUS_NAME.test(pin.name)) fail(pin, 'invalid corpus name');
}

function assertPinned<T extends CorpusDocument>(doc: unknown, pin: CorpusPin): asserts doc is T {
  const version = isRecord(doc) ? doc.version : undefined;
  if (version !== pin.name) {
    fail(pin, `version mismatch: expected ${pin.name}, got ${JSON.stringify(version)}`);
  }
  for (const [section, floor] of Object.entries(pin.minVectors)) {
    const vectors = isRecord(doc) ? doc[section] : undefined;
    if (!Array.isArray(vectors)) {
      fail(pin, `section ${section} is missing / not an array (floor ${floor})`);
    }
    if (vectors.length < floor) {
      fail(pin, `section ${section} has ${vectors.length} vectors, below the floor of ${floor}`);
    }
  }
}

export function parseCorpus<T extends CorpusDocument>(bytes: Buffer, pin: CorpusPin): T {
  assertName(pin);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== pin.sha256) {
    fail(pin, `${pin.name}.json sha256 mismatch: expected ${pin.sha256}, got ${actual}`);
  }
  const doc: unknown = JSON.parse(bytes.toString('utf8'));
  assertPinned<T>(doc, pin);
  return doc;
}

export function loadCorpus<T extends CorpusDocument>(pin: CorpusPin): T {
  assertName(pin);
  const bytes = readFileSync(resolve(__dirname, '..', '..', 'test-vectors', `${pin.name}.json`));
  return parseCorpus<T>(bytes, pin);
}
