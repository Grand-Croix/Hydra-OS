// Characterizes hasErrnoCode() as a shared-helper candidate: only an Error instance whose own or inherited
// `code` is a string qualifies.
import { describe, expect, it } from 'vitest';

import { hasErrnoCode } from '../error-utils';

class CodedError extends Error {
  readonly code = 'EADDRINUSE';
}

describe('hasErrnoCode', () => {
  it.each([
    ['an Error with a string code', Object.assign(new Error('missing'), { code: 'ENOENT' }), true],
    ['an Error subclass with a code field', new CodedError('bound'), true],
    ['an Error with an empty-string code', Object.assign(new Error('x'), { code: '' }), true],
    ['an Error with a numeric code', Object.assign(new Error('x'), { code: 2 }), false],
    ['an Error with a null code', Object.assign(new Error('x'), { code: null }), false],
    ['an Error without a code', new Error('x'), false],
    ['a plain object with a string code', { code: 'ENOENT', message: 'missing' }, false],
    ['a string', 'ENOENT', false],
    ['null', null, false],
    ['undefined', undefined, false],
  ])('%s → %s', (_label, value, expected) => {
    expect(hasErrnoCode(value)).toBe(expected);
  });

  it('accepts the errno error node:fs throws', async () => {
    const { readFileSync } = await import('node:fs');
    let thrown: unknown;
    try {
      readFileSync('/nonexistent/hydraos-golden-characterization');
    } catch (error) {
      thrown = error;
    }
    expect(hasErrnoCode(thrown)).toBe(true);
    expect(hasErrnoCode(thrown) && thrown.code).toBe('ENOENT');
  });
});
