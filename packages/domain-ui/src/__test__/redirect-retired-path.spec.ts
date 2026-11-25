import { isRedirect } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { redirectRetiredPath } from '../redirect-retired-path';

function thrownBy(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('redirectRetiredPath', () => {
  it('does nothing when there is no live path', () => {
    expect(thrownBy(() => redirectRetiredPath(undefined, { searchStr: '?a=1', hash: 'x' }))).toBeUndefined();
  });

  it('throws a replace redirect that keeps the query string and the hash', () => {
    const error = thrownBy(() => redirectRetiredPath('/zctrls/abc', { searchStr: '?page=2&q=a%20b', hash: 'tab' }));
    expect(isRedirect(error)).toBe(true);
    expect((error as { options: { href: string; replace: boolean } }).options).toMatchObject({
      href: '/zctrls/abc?page=2&q=a%20b#tab',
      replace: true,
    });
  });

  it('adds no hash marker when the location has no hash', () => {
    const error = thrownBy(() => redirectRetiredPath('/zctrls', { searchStr: '', hash: '' }));
    expect((error as { options: { href: string } }).options.href).toBe('/zctrls');
  });
});
