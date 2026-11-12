import { SLUG_MESSAGE } from '@repo/api-client';
import { describe, expect, it } from 'vitest';
import { manufacturerFormSchema } from './-manufacturer-form';

const base = { name: 'Super Micro', description: '' };

describe('manufacturerFormSchema', () => {
  it.each(['Space Slash /Q# 1', 'Bad Slug /?? ## zo5', 'Super_Micro', 'DELL'])(
    'rejects the non-URL-safe slug %j inline, so an echoed legacy slug is not a bare 400',
    (slug) => {
      const result = manufacturerFormSchema.safeParse({ ...base, slug });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(SLUG_MESSAGE);
    },
  );

  it('accepts a kebab-case slug', () => {
    expect(manufacturerFormSchema.safeParse({ ...base, slug: 'super-micro' }).success).toBe(true);
  });

  it.each(['', '   '])('keeps the blank slug %j valid and trims it so the request carries null', (slug) => {
    const result = manufacturerFormSchema.safeParse({ ...base, slug });

    expect(result.success).toBe(true);
    expect(result.data?.slug).toBe('');
  });
});
