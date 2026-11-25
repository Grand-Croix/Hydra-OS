import { describe, expect, it } from 'vitest';
import {
  organizationProfileBody,
  organizationProfileDefaults,
  organizationProfileFormSchema,
} from '../organization-profile-form';

const legacy = { logo: '/images/logo.svg', metadata: 'free text' };

describe('organizationProfileFormSchema', () => {
  it('accepts stored values that predate the URL and JSON rules', () => {
    expect(organizationProfileFormSchema(legacy).safeParse(organizationProfileDefaults(legacy)).success).toBe(true);
  });

  it('accepts blanks', () => {
    expect(organizationProfileFormSchema(legacy).safeParse({ logo: '', metadata: '' }).success).toBe(true);
  });

  it('rejects a changed logo that is not a URL and changed metadata that is not a JSON object', () => {
    const result = organizationProfileFormSchema(legacy).safeParse({ logo: 'acme.png', metadata: '[]' });
    expect(result.error?.issues.map((issue) => [issue.path, issue.message])).toEqual([
      [['logo'], 'Enter a valid URL'],
      [['metadata'], 'Metadata must be a JSON-encoded object'],
    ]);
  });
});

describe('organizationProfileBody', () => {
  it('sends nothing when neither field changed', () => {
    expect(organizationProfileBody(organizationProfileDefaults(legacy), legacy)).toEqual({});
  });

  it('sends changed fields, clearing blanks with null', () => {
    expect(organizationProfileBody({ logo: '', metadata: ' {"vatId":"GB"} ' }, legacy)).toEqual({
      logo: null,
      metadata: '{"vatId":"GB"}',
    });
  });

  it('sends a value for a field that was empty', () => {
    expect(
      organizationProfileBody({ logo: 'https://example.com/logo.png', metadata: '' }, { logo: null, metadata: null }),
    ).toEqual({ logo: 'https://example.com/logo.png' });
  });
});
