import { afterEach, describe, expect, it } from 'vitest';

import { ClusterProviderRegistry, EastWestProviderRegistry } from '../cluster-provider';

const ufm = { provider: 'ufm', attach: async () => ({ clusterId: 'c' }), detach: async () => {} };
const netris = { provider: 'netris', attach: async () => ({ clusterId: 'n' }), detach: async () => {} };

describe('EastWestProviderRegistry', () => {
  afterEach(() => {
    EastWestProviderRegistry.reset();
    ClusterProviderRegistry.reset();
  });

  it('resolves a provider by east-west type', () => {
    expect(EastWestProviderRegistry.isEmpty()).toBe(true);

    EastWestProviderRegistry.register('INFINIBAND', ufm);

    expect(EastWestProviderRegistry.isEmpty()).toBe(false);
    expect(EastWestProviderRegistry.resolve('INFINIBAND')).toBe(ufm);
    expect(EastWestProviderRegistry.resolve('ROCE')).toBeUndefined();
  });

  it('stays out of the sdn provider list', () => {
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);

    expect(ClusterProviderRegistry.list()).toEqual([netris]);
  });
});
