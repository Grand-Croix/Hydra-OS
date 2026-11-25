import { describe, expect, it } from 'vitest';

import { compileMetricFilter, validateRegexPattern } from '../monitoring.schema';

const SUBJECT = `${'a'.repeat(28)}!`;

describe('metric filter matching is linear-time (H11)', () => {
  it.each(['(a{1,20}){1,20}$', '(.*a){12}$', '.*.*.*.*.*.*.*.*x$', '(a+)+$', '(a|a)+$'])(
    'matches %s in bounded time instead of backtracking',
    (pattern) => {
      const re = compileMetricFilter(pattern);
      expect(re).not.toBeNull();

      const started = Date.now();
      expect(re!.matcher(SUBJECT).matches()).toBe(false);
      expect(Date.now() - started).toBeLessThan(1000);
    },
  );

  it('refuses constructs that force backtracking (backreferences, lookaround)', () => {
    expect(validateRegexPattern('(a)\\1+')).toMatch(/Unsupported regex pattern/);
    expect(validateRegexPattern('(?=a)a+')).toMatch(/Unsupported regex pattern/);
  });
});

describe('validateRegexPattern', () => {
  it.each([
    '^node_.*',
    'node_[a-z]+_total',
    '(cpu|mem)_total',
    '^(up|down)$',
    'ipmi_.*_state',
    '(a{2}){3}',
    'foo(bar)?baz',
    '^(\\w+\\.)+temperature$',
  ])('accepts the realistic metric filter %s', (pattern) => {
    expect(validateRegexPattern(pattern)).toBeNull();
  });

  it('still rejects an over-long pattern', () => {
    expect(validateRegexPattern('a'.repeat(201))).toMatch(/too long/);
  });

  it('still rejects a syntactically invalid pattern', () => {
    expect(validateRegexPattern('node_[')).toMatch(/Unsupported regex pattern|Invalid regex pattern/);
  });
});
