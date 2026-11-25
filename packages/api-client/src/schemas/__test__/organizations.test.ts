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

describe('UpdateOrganizationRequestSchema.country', () => {
  it('trims surrounding whitespace before checking the length', () => {
    expect(UpdateOrganizationRequestSchema.parse({ country: '  DE  ' }).country).toBe('DE');
    expect(UpdateOrganizationRequestSchema.parse({ country: `  ${'a'.repeat(100)}  ` }).country).toBe('a'.repeat(100));
    expect(UpdateOrganizationRequestSchema.safeParse({ country: `  ${'a'.repeat(101)}` }).success).toBe(false);
  });

  it('accepts null to clear the country', () => {
    expect(UpdateOrganizationRequestSchema.parse({ country: null }).country).toBeNull();
  });
});

describe('UpdateOrganizationRequestSchema.logo', () => {
  it('trims surrounding whitespace', () => {
    expect(UpdateOrganizationRequestSchema.parse({ logo: '  https://cdn.example/logo.png  ' }).logo).toBe(
      'https://cdn.example/logo.png',
    );
  });

  it('accepts null to clear the logo', () => {
    expect(UpdateOrganizationRequestSchema.parse({ logo: null }).logo).toBeNull();
  });
});

describe('UpdateOrganizationRequestSchema.email', () => {
  const domain = '@ac.baremetalgpus.com';

  function emailIssues(email: string | null): string[] {
    const result = UpdateOrganizationRequestSchema.safeParse({ email });
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  }

  function emailOfLength(total: number): string {
    const prefix = `${'x'.repeat(64)}@${'a'.repeat(63)}.${'b'.repeat(63)}.`;
    return `${prefix}${'c'.repeat(total - prefix.length - '.com'.length)}.com`;
  }

  it('accepts a 64-character local part', () => {
    expect(emailIssues(`${'x'.repeat(64)}${domain}`)).toEqual([]);
  });

  it('rejects a 65-character local part', () => {
    expect(emailIssues(`${'x'.repeat(65)}${domain}`)).toEqual(['The part before @ must be at most 64 characters']);
  });

  it('accepts a 254-character address', () => {
    const email = emailOfLength(254);
    expect(email).toHaveLength(254);
    expect(emailIssues(email)).toEqual([]);
  });

  it('rejects a 255-character address', () => {
    const email = emailOfLength(255);
    expect(email).toHaveLength(255);
    expect(emailIssues(email)).toEqual(['Email must be at most 254 characters']);
  });

  it('rejects the 321-character address that was previously stored', () => {
    expect(emailIssues(`${'x'.repeat(300)}${domain}`)).not.toEqual([]);
  });

  it('accepts null to clear the email', () => {
    expect(UpdateOrganizationRequestSchema.parse({ email: null }).email).toBeNull();
  });

  it('trims surrounding whitespace', () => {
    expect(UpdateOrganizationRequestSchema.parse({ email: '  ops@example.com  ' }).email).toBe('ops@example.com');
  });
});
