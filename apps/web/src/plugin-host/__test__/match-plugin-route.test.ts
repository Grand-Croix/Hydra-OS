import { pluginPath } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';

import { matchPluginRoute } from '../match-plugin-route';

const Page = () => null;
const table = [
  { path: '', component: Page },
  { path: 'users', component: Page },
  { path: 'users/$userId', component: Page },
  { path: 'users/new', component: Page },
];

describe('matchPluginRoute', () => {
  it('matches the empty path for an empty splat', () => {
    expect(matchPluginRoute(table, '')?.route.path).toBe('');
  });

  it('captures a $name segment', () => {
    expect(matchPluginRoute(table, 'users/42')).toEqual({ route: table[2], params: { userId: '42' } });
  });

  it('takes the first declared match', () => {
    expect(matchPluginRoute(table, 'users/new')?.route.path).toBe('users/$userId');
  });

  it('drops a trailing slash', () => {
    expect(matchPluginRoute(table, 'users/')?.route.path).toBe('users');
  });

  it('returns null when no path has the same segments', () => {
    expect(matchPluginRoute(table, 'users/42/keys')).toBeNull();
  });

  it.each(['42', 'a b', 'ü-7', '%25'])('matches the route that pluginPath built for the value %j', (userId) => {
    const href = pluginPath('demo', 'users/$userId', { userId });
    const splat = decodeURIComponent(href.slice('/plugins/demo/'.length));

    expect(matchPluginRoute(table, splat)?.params).toEqual({ userId });
  });

  it.each<[string, Record<string, string>]>([
    ['users/$user-id', { 'user-id': 'a b' }],
    ['users/$userId/keys/$keyId', { userId: 'ü-7', keyId: '%25' }],
    ['price$tag/$id', { id: 'a$b' }],
    ['$a$b', { a$b: 'x' }],
  ])('matches the path %j that pluginPath filled with %j', (path, params) => {
    const route = { path, component: Page };
    const href = pluginPath('demo', path, params);
    const splat = decodeURIComponent(href.slice('/plugins/demo/'.length));

    expect(matchPluginRoute([route], splat)).toEqual({ route, params });
  });

  it('captures one non-empty segment per $name, the only value that pluginPath accepts', () => {
    const route = { path: 'users/$userId', component: Page };

    expect(matchPluginRoute([route], 'users/a/b')).toBeNull();
    expect(matchPluginRoute([route], 'users/')).toBeNull();
    expect(() => pluginPath('demo', 'users/$userId', { userId: 'a/b' })).toThrow('must be one non-empty path segment');
    expect(() => pluginPath('demo', 'users/$userId', { userId: '' })).toThrow('must be one non-empty path segment');
  });
});
