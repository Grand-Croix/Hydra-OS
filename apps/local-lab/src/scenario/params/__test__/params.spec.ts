import { describe, expect, it } from 'vitest';

import { ParamsDocSchema } from '../../../contract';
import { ParamsInvalid, redactParams, resolveParams } from '../params';

const doc = ParamsDocSchema.parse({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['toVersion'],
  properties: {
    fromVersion: { type: 'string', default: '4.6.0' },
    toVersion: { type: 'string', 'x-stackChoice': { source: 'netris.versions' } },
    retries: { type: 'integer', minimum: 1, default: 2 },
    token: { type: 'string', 'x-secret': true },
  },
  'x-rules': [{ expr: 'params.toVersion > params.fromVersion', message: 'toVersion must be newer than fromVersion' }],
});
const env = { os: 'linux' as const, arch: 'x86_64', slot: 0 };

describe('resolveParams', () => {
  it('applies defaults and keeps user input', () => {
    expect(resolveParams(doc, { toVersion: '4.7.1' }, env)).toEqual({
      fromVersion: '4.6.0',
      toVersion: '4.7.1',
      retries: 2,
    });
  });

  it('reports schema errors with their path', () => {
    try {
      resolveParams(doc, { toVersion: '4.7.1', retries: 0 }, env);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ParamsInvalid);
      expect(error instanceof ParamsInvalid && error.problems[0]?.path).toBe('/retries');
    }
  });

  it('applies the CEL rules', () => {
    expect(() => resolveParams(doc, { toVersion: '4.5.0' }, env)).toThrow('toVersion must be newer than fromVersion');
  });

  it('reports a rule that cannot be evaluated as invalid parameters naming the rule and the reason', () => {
    const broken = ParamsDocSchema.parse({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: { fromVersion: { type: 'string', default: '4.6.0' } },
      'x-rules': [
        { expr: 'params.fromVersion', message: 'returns a string' },
        { expr: 'params.missing == "4.6.0"', message: 'reads a parameter that does not exist' },
      ],
    });
    try {
      resolveParams(broken, {}, env);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ParamsInvalid);
      const problems = error instanceof ParamsInvalid ? error.problems : [];
      expect(problems).toHaveLength(2);
      expect(problems[0]?.message).toContain("rule 'params.fromVersion'");
      expect(problems[0]?.message).toContain('not a boolean');
      expect(problems[1]?.message).toContain("rule 'params.missing == \"4.6.0\"'");
    }
  });

  it('refuses an unknown parameter', () => {
    expect(() => resolveParams(doc, { toVersion: '4.7.1', extra: 1 }, env)).toThrow(ParamsInvalid);
  });

  it('redacts secrets', () => {
    expect(redactParams(doc, { toVersion: '4.7.1', token: 's3cret' })).toEqual({ toVersion: '4.7.1', token: '***' });
  });
});
