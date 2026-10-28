import { describe, expect, it } from 'vitest';

import {
  CachingDeviceVendorHints,
  type DeviceVendorHints,
  type VendorHints,
  defaultVendorHints,
} from '../device-vendor-hints';

function hints(over: Partial<VendorHints>): VendorHints {
  return { ...defaultVendorHints(), ...over };
}

class SeqInner implements DeviceVendorHints {
  calls = 0;
  constructor(private readonly seq: VendorHints[]) {}
  async get(): Promise<VendorHints> {
    const h = this.seq[Math.min(this.calls, this.seq.length - 1)];
    this.calls += 1;
    return h;
  }
}

describe('CachingDeviceVendorHints', () => {
  it('re-discovers a blank hint after the short negative TTL, picking up a recovered BMC', async () => {
    let now = 0;
    const inner = new SeqInner([defaultVendorHints(), hints({ gpuCount: 8 })]);
    const cache = new CachingDeviceVendorHints(inner, 3600, 60, () => now);

    expect((await cache.get('dev')).gpuCount).toBe(0);
    expect(inner.calls).toBe(1);

    now = 59;
    expect((await cache.get('dev')).gpuCount).toBe(0);
    expect(inner.calls).toBe(1);

    now = 60;
    expect((await cache.get('dev')).gpuCount).toBe(8);
    expect(inner.calls).toBe(2);
  });

  it('caches a populated hint for the full TTL', async () => {
    let now = 0;
    const inner = new SeqInner([hints({ gpuCount: 8 }), defaultVendorHints()]);
    const cache = new CachingDeviceVendorHints(inner, 3600, 60, () => now);

    expect((await cache.get('dev')).gpuCount).toBe(8);
    now = 3599;
    expect((await cache.get('dev')).gpuCount).toBe(8);
    expect(inner.calls).toBe(1);
  });

  it('treats a reachable no-GPU box (drives/NICs present) as populated, not blank', async () => {
    let now = 0;
    const inner = new SeqInner([hints({ drivePaths: ['/d'], nicPaths: ['/n'] }), hints({ gpuCount: 8 })]);
    const cache = new CachingDeviceVendorHints(inner, 3600, 60, () => now);

    await cache.get('dev');
    now = 61;
    await cache.get('dev');
    expect(inner.calls).toBe(1);
  });
});
