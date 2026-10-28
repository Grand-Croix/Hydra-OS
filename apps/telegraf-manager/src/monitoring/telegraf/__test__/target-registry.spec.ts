import { describe, expect, it } from 'vitest';

import { TargetRegistry } from '../target-registry';

describe('TargetRegistry', () => {
  it('is not primed until the first mutation', () => {
    const registry = new TargetRegistry();
    expect(registry.isPrimed()).toBe(false);
    registry.upsert({ device_id: 'a' });
    expect(registry.isPrimed()).toBe(true);
  });

  it('lists devices sorted by device_id regardless of insertion order', () => {
    const registry = new TargetRegistry();
    registry.upsert({ device_id: 'c' });
    registry.upsert({ device_id: 'a' });
    registry.upsert({ device_id: 'b' });
    expect(registry.list().map((d) => d.device_id)).toEqual(['a', 'b', 'c']);
  });

  it('upsert replaces an existing device by id', () => {
    const registry = new TargetRegistry();
    registry.upsert({ device_id: 'a', monitoring_tier: 'full' });
    registry.upsert({ device_id: 'a', monitoring_tier: 'suspended' });
    expect(registry.list()).toEqual([{ device_id: 'a', monitoring_tier: 'suspended' }]);
  });

  it('remove deletes a device and primes', () => {
    const registry = new TargetRegistry();
    registry.upsert({ device_id: 'a' });
    registry.upsert({ device_id: 'b' });
    registry.remove('a');
    expect(registry.list().map((d) => d.device_id)).toEqual(['b']);
  });

  it('replaceAll swaps the whole set', () => {
    const registry = new TargetRegistry();
    registry.upsert({ device_id: 'a' });
    registry.replaceAll([{ device_id: 'x' }, { device_id: 'y' }]);
    expect(registry.list().map((d) => d.device_id)).toEqual(['x', 'y']);
  });

  it('replaceAll with an empty set primes and clears', () => {
    const registry = new TargetRegistry();
    registry.replaceAll([]);
    expect(registry.isPrimed()).toBe(true);
    expect(registry.list()).toEqual([]);
  });

  it('tierOf returns the pushed tier, defaulting to full for an unknown or untiered device', () => {
    const registry = new TargetRegistry();
    registry.upsert({ device_id: 'a', monitoring_tier: 'unauthorized' });
    registry.upsert({ device_id: 'b' });
    expect(registry.tierOf('a')).toBe('unauthorized');
    expect(registry.tierOf('b')).toBe('full');
    expect(registry.tierOf('missing')).toBe('full');
  });
});
