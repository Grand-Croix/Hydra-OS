import { describe, expect, it } from 'vitest';

import { pluginPath } from '../plugin-path';

describe('pluginPath', () => {
  it('returns the plugin root for an empty path', () => {
    expect(pluginPath('hello-world', '')).toBe('/plugins/hello-world');
  });

  it('appends a static path', () => {
    expect(pluginPath('operator-hub', 'users')).toBe('/plugins/operator-hub/users');
  });

  it('fills and encodes each $name segment', () => {
    expect(pluginPath('operator-hub', 'users/$userId/keys/$keyId', { userId: 'a b', keyId: '7' })).toBe(
      '/plugins/operator-hub/users/a%20b/keys/7',
    );
  });

  it('throws when a $name segment has no value', () => {
    expect(() => pluginPath('operator-hub', 'users/$userId')).toThrow(
      'pluginPath: no value for $userId in "users/$userId"',
    );
  });

  it('throws when a value is empty or holds a slash, because a $name segment captures one segment', () => {
    expect(() => pluginPath('operator-hub', 'users/$userId', { userId: '' })).toThrow('must be one non-empty path segment');
    expect(() => pluginPath('operator-hub', 'users/$userId', { userId: 'a/b' })).toThrow(
      'must be one non-empty path segment',
    );
  });

  it('keeps a $ inside a segment as literal text', () => {
    expect(pluginPath('operator-hub', 'price$tag')).toBe('/plugins/operator-hub/price$tag');
  });
});
