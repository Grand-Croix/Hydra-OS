// Organization metadata must be a JSON object. Surrounding whitespace is removed before the length check.
import { describe, expect, it } from 'vitest';
import { UpdateOrganizationRequestSchema } from '../organizations';

function accepts(metadata: unknown): boolean {
  return UpdateOrganizationRequestSchema.safeParse({ metadata }).success;
}

describe('UpdateOrganizationRequestSchema.metadata', () => {
  it('accepts a JSON-encoded object', () => {
    expect(accepts('{"vatId":"GB123"}')).toBe(true);
  });

  it('accepts null to clear the metadata', () => {
    expect(accepts(null)).toBe(true);
  });

  it('trims surrounding whitespace', () => {
    expect(UpdateOrganizationRequestSchema.parse({ metadata: '  {"vatId":"GB123"}  ' }).metadata).toBe(
      '{"vatId":"GB123"}',
    );
  });

  it.each([
    ['invalid JSON', '{not json'],
    ['a JSON array', '[1,2,3]'],
    ['a JSON string', '"text"'],
    ['a JSON number', '42'],
    ['JSON null', 'null'],
  ])('rejects %s', (_label, metadata) => {
    expect(accepts(metadata)).toBe(false);
  });

  it('accepts a JSON object of exactly 4096 characters', () => {
    const metadata = JSON.stringify({ k: 'x'.repeat(4096 - '{"k":""}'.length) });
    expect(metadata).toHaveLength(4096);
    expect(accepts(metadata)).toBe(true);
  });

  it('rejects a JSON object of 4097 characters', () => {
    const metadata = JSON.stringify({ k: 'x'.repeat(4097 - '{"k":""}'.length) });
    expect(metadata).toHaveLength(4097);
    expect(accepts(metadata)).toBe(false);
  });
});
