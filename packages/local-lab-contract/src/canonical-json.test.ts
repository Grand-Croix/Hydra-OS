import { describe, expect, it } from 'vitest';

import { canonicalJson } from './canonical-json';

describe('canonicalJson', () => {
  it('orders keys by code point whatever the host locale, so A comes before a and 1 before 10', () => {
    expect(canonicalJson({ a: 1, 'assets/10.txt': 2, A: 3, 'assets/1.txt': 4 })).toBe(
      '{"A":3,"a":1,"assets/1.txt":4,"assets/10.txt":2}',
    );
  });

  it('prints integer-like keys in code-point order, as jq -cS does', () => {
    expect(canonicalJson({ 2: 'b', 10: 'a' })).toBe('{"10":"a","2":"b"}');
  });

  it('orders a key beyond the basic plane after every key inside it', () => {
    expect(canonicalJson({ '\u{1F600}': 1, ﬀ: 2 })).toBe('{"ﬀ":2,"\u{1F600}":1}');
  });

  it('sorts nested objects, keeps array order and drops undefined members like JSON.stringify', () => {
    expect(canonicalJson({ b: [{ d: 1, c: undefined }, 3, undefined], a: null })).toBe(
      '{"a":null,"b":[{"d":1},3,null]}',
    );
  });

  it('gives the same text to two values that differ only in key order', () => {
    expect(canonicalJson({ x: { q: 1, p: 2 }, y: 'z' })).toBe(canonicalJson({ y: 'z', x: { p: 2, q: 1 } }));
  });
});
