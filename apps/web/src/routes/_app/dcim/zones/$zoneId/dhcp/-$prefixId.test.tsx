import { describe, expect, it } from 'vitest';
import { isPrefixLoadError, prefixBelongsToZone } from './$prefixId';

describe('prefixBelongsToZone (zone-ownership URL guard)', () => {
  it('is true only when the prefix zone exactly matches the URL zone', () => {
    expect(prefixBelongsToZone('zone-1', 'zone-1')).toBe(true);
  });

  it('is false when the prefix belongs to a different zone (cross-zone access blocked)', () => {
    expect(prefixBelongsToZone('zone-2', 'zone-1')).toBe(false);
  });

  it('is false for a zoneless prefix (null never belongs to a URL zone)', () => {
    expect(prefixBelongsToZone(null, 'zone-1')).toBe(false);
  });
});

// Errors are shaped as ts-rest's react-query v5 hooks throw them: the whole non-2xx response.
const errorResponse = (status: number) => ({ status, body: { message: 'x' }, headers: new Headers() });

describe('isPrefixLoadError (distinguish load failure from not-found)', () => {
  it('is false for a thrown 404 response (genuine not-found renders "Prefix not found.")', () => {
    expect(isPrefixLoadError(errorResponse(404), true)).toBe(false);
  });

  it('is true for any other thrown error response (e.g. 400, 401, 500)', () => {
    expect(isPrefixLoadError(errorResponse(400), true)).toBe(true);
    expect(isPrefixLoadError(errorResponse(401), true)).toBe(true);
    expect(isPrefixLoadError(errorResponse(500), true)).toBe(true);
  });

  it('is true on a network/transport failure (an Error with no status)', () => {
    expect(isPrefixLoadError(new TypeError('Failed to fetch'), true)).toBe(true);
  });

  it('is false while loading or after a 200 (no error)', () => {
    expect(isPrefixLoadError(undefined, false)).toBe(false);
  });
});
