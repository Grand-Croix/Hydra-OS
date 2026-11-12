// Proves the baremetal nickname schemas reject what the anti-spoofing sanitizer would strip,
// cap the trimmed value at 255 characters, and let an empty nickname through as the clear signal.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { baremetalRoutes } from '../../contract/baremetal';
import { UpdateNicknameRequestSchema, UpdateServerInfoRequestSchema } from '../baremetal';
import { ErrorResponseSchema } from '../responses';

const issuesOf = (result: z.SafeParseReturnType<unknown, unknown>) =>
  result.error?.issues.map(({ path, message }) => ({ path, message })) ?? [];

describe('UpdateNicknameRequestSchema', () => {
  it('rejects the script payload and names each disallowed character once', () => {
    const result = UpdateNicknameRequestSchema.safeParse({ nickname: '<script>alert(1)</script>' });
    expect(result.success).toBe(false);
    expect(issuesOf(result)).toEqual([
      { path: ['nickname'], message: 'Nickname contains characters that are not allowed: < > /' },
    ]);
  });

  it('rejects an apostrophe because it is in the anti-spoofing set', () => {
    const result = UpdateNicknameRequestSchema.safeParse({ nickname: "John's rack box" });
    expect(issuesOf(result)).toEqual([
      { path: ['nickname'], message: "Nickname contains characters that are not allowed: '" },
    ]);
  });

  it.each([
    ['a"b', '"'],
    ['a\\b', '\\'],
    ['a&amp;b', '&amp;'],
    ['a&#39;b', '&#39;'],
    ['a&#x2F;b', '&#x2F;'],
    ['a‮b', 'U+202E'],
    ['a‭b', 'U+202D'],
    ['a‎b', 'U+200E'],
    ['a‏b', 'U+200F'],
  ])('rejects %j and names it as %s', (nickname, token) => {
    const result = UpdateNicknameRequestSchema.safeParse({ nickname });
    expect(issuesOf(result)).toEqual([
      { path: ['nickname'], message: `Nickname contains characters that are not allowed: ${token}` },
    ]);
  });

  it('rejects a nickname over 255 characters', () => {
    const result = UpdateNicknameRequestSchema.safeParse({ nickname: 'x'.repeat(256) });
    expect(issuesOf(result)).toEqual([{ path: ['nickname'], message: 'Nickname must be at most 255 characters' }]);
  });

  it('measures the cap after trimming', () => {
    const result = UpdateNicknameRequestSchema.safeParse({ nickname: `  ${'x'.repeat(255)}  ` });
    expect(result.success && result.data.nickname).toBe('x'.repeat(255));
  });

  it('parses an empty or whitespace-only nickname to the empty clear signal', () => {
    expect(UpdateNicknameRequestSchema.parse({ nickname: '   ' }).nickname).toBe('');
    expect(UpdateNicknameRequestSchema.parse({ nickname: '' }).nickname).toBe('');
  });

  it('keeps a bare ampersand and non-ASCII letters the sanitizer leaves alone', () => {
    expect(UpdateNicknameRequestSchema.parse({ nickname: '  rack & row-1 (Ä)  ' }).nickname).toBe('rack & row-1 (Ä)');
  });
});

describe('UpdateServerInfoRequestSchema nickname', () => {
  it('applies the same character and length rules', () => {
    expect(issuesOf(UpdateServerInfoRequestSchema.safeParse({ nickname: '<b>' }))).toEqual([
      { path: ['nickname'], message: 'Nickname contains characters that are not allowed: < >' },
    ]);
    expect(issuesOf(UpdateServerInfoRequestSchema.safeParse({ nickname: 'x'.repeat(256) }))).toEqual([
      { path: ['nickname'], message: 'Nickname must be at most 255 characters' },
    ]);
  });

  it('leaves an omitted nickname undefined and trims a blank one to empty', () => {
    expect(UpdateServerInfoRequestSchema.parse({}).nickname).toBeUndefined();
    expect(UpdateServerInfoRequestSchema.parse({ nickname: '   ' }).nickname).toBe('');
  });
});

describe('baremetal nickname routes', () => {
  it('declare the validation 400 like the sibling device update routes', () => {
    expect(baremetalRoutes.updateServerNickname.responses[400]).toBe(ErrorResponseSchema);
    expect(baremetalRoutes.updateServerInfo.responses[400]).toBe(ErrorResponseSchema);
  });
});
