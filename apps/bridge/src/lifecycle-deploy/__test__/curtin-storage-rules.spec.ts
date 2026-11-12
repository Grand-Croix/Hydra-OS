// Characterizes the encrypt-restricted mountpoint helper as a shared-helper candidate: an exact,
// case-sensitive match against five system mountpoints, with no path normalization.
import { describe, expect, it } from 'vitest';

import { ENCRYPT_RESTRICTED_MOUNTPOINTS, isEncryptRestrictedMountpoint } from '../curtin-storage-rules';

describe('isEncryptRestrictedMountpoint', () => {
  it('restricts exactly the five system mountpoints', () => {
    expect([...ENCRYPT_RESTRICTED_MOUNTPOINTS].sort()).toEqual(['/', '/home', '/tmp', '/usr', '/var']);
  });

  it.each([
    ['/', true],
    ['/home', true],
    ['/tmp', true],
    ['/usr', true],
    ['/var', true],
    ['/var/lib', false],
    ['/home/', false],
    ['/usr/local', false],
    ['/boot', false],
    ['/boot/efi', false],
    ['/data', false],
    ['/Home', false],
    ['home', false],
    ['//', false],
    [' /', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('%s → %s', (mountpoint, expected) => {
    expect(isEncryptRestrictedMountpoint(mountpoint)).toBe(expected);
  });
});
