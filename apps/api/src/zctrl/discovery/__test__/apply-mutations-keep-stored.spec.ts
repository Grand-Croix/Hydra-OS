import { InterfaceType } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { keepStoredInterfaceValues } from '../apply-mutations';

describe('keepStoredInterfaceValues', () => {
  it('never replaces a stored identity field with a null report', () => {
    const kept = keepStoredInterfaceValues(
      { name: 'mlx5_0', guid: null, linkType: null, pciDeviceId: null, maxSpeedGbps: null },
      { type: null },
    );
    expect(kept).toMatchObject({
      name: 'mlx5_0',
      guid: undefined,
      linkType: undefined,
      pciDeviceId: undefined,
      maxSpeedGbps: undefined,
    });
  });

  it('writes link state through, nulls included', () => {
    const kept = keepStoredInterfaceValues(
      { name: 'mlx5_0', portState: null, linkOperUp: false, linkPhysicalUp: null },
      { type: null },
    );
    expect(kept).toMatchObject({ portState: null, linkOperUp: false, linkPhysicalUp: null });
  });

  it('writes non-null reports through', () => {
    const kept = keepStoredInterfaceValues(
      { name: 'mlx5_0', guid: 'a088:c203:00e1:0000', linkOperUp: false },
      { type: null },
    );
    expect(kept).toMatchObject({ guid: 'a088:c203:00e1:0000', linkOperUp: false });
  });

  it('fills an empty type', () => {
    const kept = keepStoredInterfaceValues({ name: 'mlx5_0', type: InterfaceType.INFINIBAND_XDR }, { type: null });
    expect(kept.type).toBe(InterfaceType.INFINIBAND_XDR);
  });

  it('never overwrites a stored type with another InfiniBand type', () => {
    const kept = keepStoredInterfaceValues(
      { name: 'mlx5_0', type: InterfaceType.INFINIBAND_XDR, linkType: 'INFINIBAND' },
      { type: InterfaceType.INFINIBAND_NDR },
    );
    expect(kept.type).toBeUndefined();
  });

  it('never overwrites a non-InfiniBand stored type', () => {
    const kept = keepStoredInterfaceValues(
      { name: 'mlx5_0', type: InterfaceType.INFINIBAND_XDR },
      { type: InterfaceType.ETHERNET_800G },
    );
    expect(kept.type).toBeUndefined();
  });

  it('clears an InfiniBand type once the port reports an Ethernet link', () => {
    const kept = keepStoredInterfaceValues(
      { name: 'mlx5_0', type: null, linkType: 'ETHERNET' },
      { type: InterfaceType.INFINIBAND_NDR, linkType: 'INFINIBAND' },
    );
    expect(kept.type).toBeNull();
    expect(kept.linkType).toBe('ETHERNET');
  });
});
