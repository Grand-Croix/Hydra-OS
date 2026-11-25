import { afterEach, describe, expect, it } from 'vitest';

import { buildRedfishConfig, getRedfishConfig, resetOobConfigForTests } from '../oob.config';

afterEach(() => {
  resetOobConfigForTests();
});

describe('buildRedfishConfig', () => {
  it('defaults timeout to 30 and content type to application/json', () => {
    const cfg = buildRedfishConfig({});
    expect(cfg.timeout).toBe(30);
    expect(cfg.defaultContentType).toBe('application/json');
  });

  it('defaults the Dell BIOS job stall to 20 minutes and the absolute cap to 90 minutes', () => {
    const cfg = buildRedfishConfig({});
    expect(cfg.dellBiosJobStallTimeoutSeconds).toBe(1200);
    expect(cfg.dellBiosJobAbsoluteTimeoutSeconds).toBe(5400);
  });

  it('honors DELL_BIOS_JOB_* overrides', () => {
    const cfg = buildRedfishConfig({
      DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS: '300',
      DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS: '3600',
    });
    expect(cfg.dellBiosJobStallTimeoutSeconds).toBe(300);
    expect(cfg.dellBiosJobAbsoluteTimeoutSeconds).toBe(3600);
  });

  it.each(['0', '-1'])(
    'rejects a non-positive Dell stall timeout so a misconfigured zone controller never polls forever (%s)',
    (stall) => {
      expect(() => buildRedfishConfig({ DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS: stall })).toThrow(
        /DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS.*positive/,
      );
    },
  );

  it('rejects a non-positive Dell absolute timeout before comparing it to the stall timeout', () => {
    const build = () => buildRedfishConfig({ DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS: '0' });
    expect(build).toThrow(/DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS.*positive/);
    expect(build).not.toThrow(/greater than/);
  });

  it.each([
    ['1200', '1200'],
    ['1200', '600'],
  ])('requires the Dell absolute timeout to exceed the stall timeout (stall=%s, absolute=%s)', (stall, absolute) => {
    expect(() =>
      buildRedfishConfig({
        DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS: stall,
        DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS: absolute,
      }),
    ).toThrow(/DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS.*greater than/);
  });

  it('rejects a non-integer Dell timeout', () => {
    expect(() => buildRedfishConfig({ DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS: 'abc' })).toThrow();
  });
});

describe('singleton getters', () => {
  it('getRedfishConfig caches', () => {
    const a = getRedfishConfig();
    const b = getRedfishConfig();
    expect(a).toBe(b);
  });
});
