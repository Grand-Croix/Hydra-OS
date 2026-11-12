import { describe, expect, it } from 'vitest';
import { CreateOrganizationRequestSchema, UpdateOrganizationRequestSchema } from '../organizations';

const type = 'DemandCustomer';

const REQUIRED = 'Organization name is required';
const UNSTORABLE = 'Organization name contains characters that cannot be stored';

function createIssues(name: string): string[] {
  const result = CreateOrganizationRequestSchema.safeParse({ name, type });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function updateIssues(name: string): string[] {
  const result = UpdateOrganizationRequestSchema.safeParse({ name });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('OrganizationNameSchema', () => {
  it.each([
    ['a zero-width space', '\u200b'],
    ['two zero-width spaces', '\u200b\u200b'],
    ['a word joiner', '\u2060'],
    ['zero-width spaces among blanks', ' \u200b \u200b '],
  ])('rejects %s, which survives trim but renders as nothing', (_label, name) => {
    expect(createIssues(name)).toEqual([REQUIRED]);
  });

  it('rejects a nul, which postgres cannot store in a text column', () => {
    expect(createIssues('Acme\u0000')).toEqual([UNSTORABLE]);
  });

  it.each([
    ['a trailing lone high surrogate', 'Acme\ud800'],
    ['a trailing lone low surrogate', 'Acme\udc00'],
    ['a leading lone low surrogate', '\udc00Acme'],
  ])('rejects %s, which cannot be encoded as utf-8', (_label, name) => {
    expect(createIssues(name)).toEqual([UNSTORABLE]);
  });

  it.each([
    ['a plain name', 'Acme Labs'],
    ['a name with a trailing zero-width space', 'Acme\u200b'],
    ['a name that is an emoji built from a surrogate pair', '\u{1f680}'],
    ['a cjk name', '\u4e2d\u6587\u516c\u53f8'],
    ['an accented latin name', 'Soci\u00e9t\u00e9 G\u00e9n\u00e9rale'],
    ['a right-to-left name', '\u0634\u0631\u0643\u0629'],
  ])('accepts %s', (_label, name) => {
    expect(createIssues(name)).toEqual([]);
  });
});

describe('UpdateOrganizationRequestSchema.name', () => {
  it.each([
    ['a zero-width space', '\u200b', REQUIRED],
    ['a word joiner', '\u2060', REQUIRED],
    ['a nul', 'Acme\u0000', UNSTORABLE],
    ['a lone surrogate', 'Acme\ud800', UNSTORABLE],
    ['a lone low surrogate', 'Acme\udc00', UNSTORABLE],
  ])('rejects %s on update too', (_label, name, message) => {
    expect(updateIssues(name)).toEqual([message]);
  });

  it('still accepts a plain name', () => {
    expect(updateIssues('Acme Labs')).toEqual([]);
  });
});
