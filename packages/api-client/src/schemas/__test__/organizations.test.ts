import { describe, expect, it } from 'vitest';
import { CreateOrganizationRequestSchema, UpdateOrganizationRequestSchema } from '../organizations';

const type = 'DemandCustomer';

function nameIssues(name: string): string[] {
  const result = CreateOrganizationRequestSchema.safeParse({ name, type });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('CreateOrganizationRequestSchema.name', () => {
  it('trims surrounding whitespace', () => {
    expect(CreateOrganizationRequestSchema.parse({ name: '  Acme Labs  ', type }).name).toBe('Acme Labs');
  });

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
  ])('rejects an %s name as required', (_label, name) => {
    expect(nameIssues(name)).toEqual(['Organization name is required']);
  });

  it('accepts 100 characters', () => {
    expect(nameIssues('a'.repeat(100))).toEqual([]);
  });

  it('accepts 100 characters with surrounding whitespace', () => {
    expect(nameIssues(` ${'a'.repeat(100)} `)).toEqual([]);
  });

  it('rejects 101 characters with the limit in the message', () => {
    expect(nameIssues('a'.repeat(101))).toEqual(['Organization name must be at most 100 characters']);
  });
});

describe('UpdateOrganizationRequestSchema.name', () => {
  it('leaves the name optional', () => {
    expect(UpdateOrganizationRequestSchema.safeParse({}).success).toBe(true);
  });

  it('trims the name and rejects a whitespace-only one', () => {
    expect(UpdateOrganizationRequestSchema.parse({ name: ' Acme ' }).name).toBe('Acme');
    expect(UpdateOrganizationRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
  });
});
