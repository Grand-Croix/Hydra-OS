import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { gpuvalReport, runGpuval } from '../benchmark.js';

function strictObjects(schema: z.ZodTypeAny, path: string): string[] {
  if (schema instanceof z.ZodObject) {
    const own = schema._def.unknownKeys === 'strict' ? [path] : [];
    const shape: z.ZodRawShape = schema.shape;
    return [...own, ...Object.entries(shape).flatMap(([key, value]) => strictObjects(value, `${path}.${key}`))];
  }
  if (schema instanceof z.ZodArray) return strictObjects(schema.element, `${path}[]`);
  if (schema instanceof z.ZodRecord) return strictObjects(schema.valueSchema, `${path}{}`);
  if (schema instanceof z.ZodNullable || schema instanceof z.ZodOptional) return strictObjects(schema.unwrap(), path);
  return [];
}

const base = {
  runner_image: 'brokkr.lan:5000/project/gpuval-runner:v1.0.0',
  image_prefix: 'brokkr.lan:5000/project/',
  profile: 'quick',
  run_id: '550e8400-e29b-41d4-a716-446655440000',
  timeout_s: 3600,
};

describe('benchmark.runGpuval', () => {
  it('accepts a profile, a test selection, a GPU count and the Hugging Face settings', () => {
    const input = runGpuval.input.parse({
      ...base,
      tests: ['health', 'primitives.gemm'],
      expect_gpus: 8,
      hf_endpoint: 'http://brokkr.lan:8095',
      hf_token: 'hf_x',
    });
    expect(input).toMatchObject({ tests: ['health', 'primitives.gemm'], expect_gpus: 8, hf_token: 'hf_x' });
  });

  it.each(['soak', 'Quick', ''])('rejects the profile %j', (profile) => {
    expect(runGpuval.input.safeParse({ ...base, profile }).success).toBe(false);
  });

  it.each(['Health', 'health,burnin', 'health;rm -rf /', 'primitives.', '--only'])(
    'rejects the test selection %j',
    (test) => {
      expect(runGpuval.input.safeParse({ ...base, tests: [test] }).success).toBe(false);
    },
  );

  it.each(['../etc', 'run/1', 'run 1', ''])('rejects the run id %j', (run_id) => {
    expect(runGpuval.input.safeParse({ ...base, run_id }).success).toBe(false);
  });

  it('accepts http and https Hugging Face endpoints only', () => {
    const parse = (hf_endpoint: string) => runGpuval.input.safeParse({ ...base, hf_endpoint }).success;
    expect(parse('http://brokkr.lan:8095')).toBe(true);
    expect(parse('https://x')).toBe(true);
    for (const endpoint of ['file:///etc/passwd', 'ftp://x', 'javascript:alert(1)', 'not a url']) {
      expect(parse(endpoint)).toBe(false);
    }
  });
});

describe('gpuvalReport', () => {
  it('rejects unknown keys at no level, so a field from a later gpuval release cannot discard a run', () => {
    expect(strictObjects(gpuvalReport, 'report')).toEqual([]);
  });

  it('would find a strict object nested in an array of records', () => {
    const schema = z.object({ hosts: z.array(z.record(z.string(), z.object({ id: z.string() }).strict())) });
    expect(strictObjects(schema, 'report')).toEqual(['report.hosts[]{}']);
  });
});
