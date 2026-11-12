import { CORE_CONTRACTS } from '@hydrahost/plugin-sdk';
import { ZoneEastWestNetworkType } from '@repo/database';
import { describe, expect, it } from 'vitest';

describe('east-west fabric contract keys', () => {
  it('equal the stored zone east-west network types', () => {
    const definition = CORE_CONTRACTS['hydraos/east-west-fabric/v1'];
    const keys = definition.cardinality === 'one-per-key' ? definition.keys : undefined;

    expect([...(keys ?? [])].sort()).toEqual(Object.values(ZoneEastWestNetworkType).sort());
  });
});
