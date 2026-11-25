// Pins the encrypt-restricted mountpoints: an exact, case-sensitive match against five system
// mountpoints with no path normalization, exported as the ordered tuple api-client re-exports.
import { describe, expect, it } from 'vitest';

import { ENCRYPT_RESTRICTED_MOUNTPOINTS, isEncryptRestrictedMountpoint } from '..';

describe('ENCRYPT_RESTRICTED_MOUNTPOINTS', () => {
  it('lists exactly the five system mountpoints in order', () => {
    expect(ENCRYPT_RESTRICTED_MOUNTPOINTS).toEqual(['/', '/home', '/tmp', '/usr', '/var']);
  });

  it('is a plain, unfrozen array like the api-client constant it replaces', () => {
    expect(Array.isArray(ENCRYPT_RESTRICTED_MOUNTPOINTS)).toBe(true);
    expect(Object.isFrozen(ENCRYPT_RESTRICTED_MOUNTPOINTS)).toBe(false);
  });
});

describe('isEncryptRestrictedMountpoint', () => {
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
    ['/ ', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('%j -> %s', (mountpoint, expected) => {
    expect(isEncryptRestrictedMountpoint(mountpoint)).toBe(expected);
  });

  it('agrees with the exported list for every entry', () => {
    for (const mountpoint of ENCRYPT_RESTRICTED_MOUNTPOINTS) {
      expect(isEncryptRestrictedMountpoint(mountpoint)).toBe(true);
    }
  });
});
