// Pins sanitizeNickname output, including the sequential pattern order that turns &am/p; into nothing.
import { describe, expect, it } from 'vitest';
import { sanitizeNickname } from '../sanitize-nickname.util';

describe('sanitizeNickname', () => {
  it.each([
    ['&am/p;', ''],
    ['a‮b‏c', 'abc'],
    ['x&#39;y&#x2F;z', 'xyz'],
    ['<b>"q"</b>', 'bqb'],
    ['rack & row', 'rack & row'],
  ])('sanitizes %j to %j', (input, expected) => {
    expect(sanitizeNickname(input)).toBe(expected);
  });
});
