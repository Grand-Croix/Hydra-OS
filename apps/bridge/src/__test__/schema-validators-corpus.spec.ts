import { describe, expect, it } from 'vitest';

import {
  prometheusMetricsRequestSchema,
  rejectPathTraversal,
  validateRegexPattern,
} from '../monitoring/monitoring.schema.js';
import { networkScanSagaPayloadSchema } from '../network-scan/network-scan.schema.js';
import { loadCorpus } from './load-corpus.js';

interface CidrVector {
  name: string;
  value: string;
  accepts: boolean;
  notes: string;
}

interface PathTraversalVector {
  name: string;
  value: string;
  ok: boolean;
  notes: string;
}

interface RegexVector {
  name: string;
  pattern: string;
  ok: boolean;
  reject_reason: 'too_long' | 'invalid_regex' | null;
  notes: string;
}

interface SchemaValidatorsCorpus {
  version: string;
  cidr_vectors: CidrVector[];
  path_traversal_vectors: PathTraversalVector[];
  regex_vectors: RegexVector[];
}

const corpus = loadCorpus<SchemaValidatorsCorpus>({
  name: 'schema-validators-v1',
  sha256: '7a61dcdc60a25c19fa903eec98cabcb94bc4cddb3729cc97bb6b368c4c274b41',
  minVectors: { cidr_vectors: 20, path_traversal_vectors: 10, regex_vectors: 10 },
});

function classifyRegexRejection(message: string): string {
  if (message.includes('too long')) return 'too_long';
  if (message.includes('Invalid regex pattern')) return 'invalid_regex';
  return `unknown:${message}`;
}

describe('schema-validators-v1 corpus — CIDR', () => {
  it('cidr: carries both accept and reject vectors', () => {
    expect(corpus.cidr_vectors.some((v) => v.accepts)).toBe(true);
    expect(corpus.cidr_vectors.some((v) => !v.accepts)).toBe(true);
  });

  it.each(corpus.cidr_vectors.map((v) => [v.name, v] as const))('cidr: %s', (_name, vector) => {
    expect(networkScanSagaPayloadSchema.safeParse({ subnet: vector.value }).success, vector.notes).toBe(vector.accepts);
  });
});

describe('schema-validators-v1 corpus — path traversal', () => {
  it.each(corpus.path_traversal_vectors.map((v) => [v.name, v] as const))('redfish path guard: %s', (_name, vector) => {
    expect(rejectPathTraversal(vector.value, 'endpoint') === null, vector.notes).toBe(vector.ok);
  });

  it.each(corpus.path_traversal_vectors.map((v) => [v.name, v] as const))(
    'prometheus metrics_path: %s',
    (_name, vector) => {
      const result = prometheusMetricsRequestSchema.safeParse({ target_ip: '10.0.0.1', metrics_path: vector.value });

      expect(result.success, vector.notes).toBe(vector.ok);
    },
  );
});

describe('schema-validators-v1 corpus — regex patterns', () => {
  it.each(corpus.regex_vectors.map((v) => [v.name, v] as const))('regex: %s', (_name, vector) => {
    const error = validateRegexPattern(vector.pattern);

    expect(error === null, vector.notes).toBe(vector.ok);
    if (error !== null) {
      expect(classifyRegexRejection(error)).toBe(vector.reject_reason);
    }
  });

  it('accepts a null metric_include and metric_exclude because the list validator short-circuits', () => {
    const result = prometheusMetricsRequestSchema.safeParse({
      target_ip: '10.0.0.1',
      metric_include: null,
      metric_exclude: null,
    });

    expect(result.success).toBe(true);
  });

  it('reports only the first invalid pattern in a metric_include list', () => {
    const result = prometheusMetricsRequestSchema.safeParse({
      target_ip: '10.0.0.1',
      metric_include: ['cpu.*', '(unclosed', '[unclosed'],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]?.path).toEqual(['metric_include']);
    expect(result.error?.issues[0]?.message).toContain("Invalid regex pattern '(unclosed'");
    expect(result.error?.issues[0]?.message).not.toContain('[unclosed');
  });
});
