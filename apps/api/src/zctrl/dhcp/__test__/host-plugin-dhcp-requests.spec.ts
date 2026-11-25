import { describe, expect, it, vi } from 'vitest';
import type { DhcpConfigPublisherService } from '../dhcp-config-publisher.service';
import type { DhcpDerivationService } from '../dhcp-derivation.service';
import { HostPluginDhcpRequests } from '../host-plugin-dhcp-requests';

function setup(republishOne: boolean, publishZoneOps: boolean) {
  const publisher = {
    republishOne: vi.fn().mockResolvedValue(republishOne),
    publishZoneOps: vi.fn().mockResolvedValue(publishZoneOps),
  };
  const derivation = { listReservationsForPrefix: vi.fn().mockResolvedValue([{ mac: 'aa:bb:cc:dd:ee:ff' }]) };
  return {
    publisher,
    derivation,
    host: new HostPluginDhcpRequests(
      publisher as unknown as DhcpConfigPublisherService,
      derivation as unknown as DhcpDerivationService,
    ),
  };
}

describe('HostPluginDhcpRequests', () => {
  it('maps the prefix publish outcome to published', async () => {
    const ok = setup(true, true);
    await expect(ok.host.republishPrefix({ prefixId: 'p-1' })).resolves.toEqual({ published: true });
    expect(ok.publisher.republishOne).toHaveBeenCalledWith('p-1');

    const failed = setup(false, true);
    await expect(failed.host.republishPrefix({ prefixId: 'p-1' })).resolves.toEqual({ published: false });
  });

  it('maps the zone ops publish outcome to published', async () => {
    const { host, publisher } = setup(true, false);
    await expect(host.republishZoneOps({ zoneId: 'z-1' })).resolves.toEqual({ published: false });
    expect(publisher.publishZoneOps).toHaveBeenCalledWith('z-1');
  });

  it('lists reservations without an organization scope', async () => {
    const { host, derivation } = setup(true, true);
    await expect(host.listPrefixReservations({ prefixId: 'p-1' })).resolves.toEqual([{ mac: 'aa:bb:cc:dd:ee:ff' }]);
    expect(derivation.listReservationsForPrefix).toHaveBeenCalledWith('p-1');
  });
});
