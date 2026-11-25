import { describe, expect, it } from 'vitest';
import { ADMIN_ROLE_LIST_PATHS, HUB_ROLE_LIST_PATHS } from '../device-role-list-paths';

describe('role list paths', () => {
  it('links the zone controller role to the live list of each app', () => {
    expect(HUB_ROLE_LIST_PATHS.Bridge).toBe('/dcim/zctrls');
    expect(ADMIN_ROLE_LIST_PATHS.Bridge).toBe('/zctrls');
  });

  it('holds no retired path in either map', () => {
    const paths = [...Object.values(HUB_ROLE_LIST_PATHS), ...Object.values(ADMIN_ROLE_LIST_PATHS)];

    expect(paths.filter((path) => path?.includes('bridges'))).toEqual([]);
  });

  it('keeps the other roles on their own lists', () => {
    expect(HUB_ROLE_LIST_PATHS.Server).toBe('/dcim/servers');
    expect(ADMIN_ROLE_LIST_PATHS.Switch).toBe('/switches');
  });
});
