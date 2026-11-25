import { getContractToken } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';

import { pluginManifest } from '../../manifest';
import { NetrisClusterProvider } from '../netris-cluster.provider';
import { NetrisModule } from '../netris.module';

describe('NetrisModule contracts', () => {
  it('supplies its cluster provider through the sdn provider contract token', () => {
    const providers: unknown[] = Reflect.getMetadata('providers', NetrisModule) ?? [];

    expect(providers).toContainEqual({
      provide: getContractToken('hydraos/sdn-provider/v1'),
      useExisting: NetrisClusterProvider,
    });
  });

  it('declares the sdn provider contract', () => {
    expect(pluginManifest.provides).toEqual(['hydraos/sdn-provider/v1']);
  });

  it('names its clusters with its plugin id', () => {
    const provider = Reflect.construct(NetrisClusterProvider, [{}, {}, {}]);

    expect(provider.provider).toBe(pluginManifest.id);
  });
});
