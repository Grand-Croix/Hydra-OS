import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  isUnchangedPlainText,
  PLAIN_TEXT_RULES,
  plainTextInputSchema,
  rejectDisallowedPlainText,
  rejectDisallowedPlainTextUnlessUnchanged,
} from '../plain-text';

const field = (refine: (value: string, ctx: z.RefinementCtx) => void) => z.string().superRefine(refine);

const messages = (schema: z.ZodType, value: string) => {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('plain text', () => {
  const schema = field(rejectDisallowedPlainText('Name'));

  it('rejects each disallowed class and accepts plain text', () => {
    expect(messages(schema, 'plain name')).toEqual([]);
    expect(messages(schema, 'a<b>')).toEqual(['Name contains characters that are not allowed: < >']);
    expect(messages(schema, 'say "hi"')).toEqual(['Name contains characters that are not allowed: "']);
    expect(messages(schema, "it's")).toEqual(["Name contains characters that are not allowed: '"]);
    expect(messages(schema, 'a/b\\c')).toEqual(['Name contains characters that are not allowed: / \\']);
    expect(messages(schema, 'a&amp;b')).toEqual(['Name contains characters that are not allowed: &amp;']);
    expect(messages(schema, 'a\u202Eb')).toEqual(['Name contains characters that are not allowed: U+202E']);
    expect(PLAIN_TEXT_RULES).toContain('HTML entities');
  });

  it('keeps an unchanged stored value and still rejects a changed one', () => {
    const stored = field(rejectDisallowedPlainTextUnlessUnchanged('Name', '  rack/key  '));
    expect(stored.parse('rack/key')).toBe('rack/key');
    expect(messages(stored, 'rack/other')).toEqual(['Name contains characters that are not allowed: /']);
    expect(messages(field(rejectDisallowedPlainTextUnlessUnchanged('Name', '   ')), 'rack/key')).toEqual([
      'Name contains characters that are not allowed: /',
    ]);
    expect(messages(field(rejectDisallowedPlainTextUnlessUnchanged('Name', null)), 'rack/key')).toEqual([
      'Name contains characters that are not allowed: /',
    ]);
  });

  it('builds one trimmed field for a new value and an unchanged stored value', () => {
    const open = plainTextInputSchema('Name');
    expect(open.parse('  plain  ')).toBe('plain');
    expect(messages(open, 'rack/key')).toEqual(['Name contains characters that are not allowed: /']);

    const stored = plainTextInputSchema('Name', '  rack/key  ');
    expect(stored.parse('  rack/key  ')).toBe('rack/key');
    expect(messages(stored, 'rack/other')).toEqual(['Name contains characters that are not allowed: /']);
    expect(messages(plainTextInputSchema('Name', '   '), 'rack/key')).toEqual([
      'Name contains characters that are not allowed: /',
    ]);

    const bounded = plainTextInputSchema('Name', null, {
      min: 1,
      max: 4,
      minMessage: 'Name is required',
      maxMessage: 'Name must be 4 characters or less',
    });
    expect(messages(bounded, '   ')).toEqual(['Name is required']);
    expect(messages(bounded, 'abcde')).toEqual(['Name must be 4 characters or less']);
    expect(bounded.parse(' ab ')).toBe('ab');
  });

  it('treats trim-equal values as unchanged, reading a missing stored value as empty', () => {
    expect(isUnchangedPlainText('  rack/key  ')('rack/key ')).toBe(true);
    expect(isUnchangedPlainText('rack/key')('rack/other')).toBe(false);
    expect(isUnchangedPlainText(null)('')).toBe(true);
    expect(isUnchangedPlainText(undefined)('   ')).toBe(true);
    expect(isUnchangedPlainText(null)('rack/key')).toBe(false);
    expect(isUnchangedPlainText('rack/key')('')).toBe(false);
  });
});
