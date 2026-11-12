// Proves: the sessions list narrows to the sessions matching the chosen device, zone, ASN, peer group or status.
// Setup: two run-unique sessions on fresh 4-byte ASNs (one picked in asdot) and a peer group: one on cpu-2 in sim-zone, one without a device.
import { test } from '@e2e-dev/web';
import { asdot } from '@repo/utils';
import { expect } from 'e2e';
import { pick, sessionRow, signInAsSupplier, withBgpLab } from '../support/bgp.js';

test(
  'the sessions list filters by device, zone, ASN, peer group and status',
  { timeout: 420_000 },
  async ({ app, agent, screen }) => {
    await withBgpLab(async (lab) => {
      const device = await lab.device('cpu-2');
      const shared = await lab.createAsn();
      const own = await lab.createAsn();
      const group = await lab.createPeerGroup('filter-group');
      const zone = (await lab.zones()).find((candidate) => candidate.name === 'sim-zone');
      if (!zone) throw new Error('the supplier has no sim-zone');
      const placed = await lab.createSession('placed', {
        deviceId: device.id,
        localAsnId: shared.id,
        peerGroupId: group.id,
        status: 'ACTIVE',
      });
      const loose = await lab.createSession('loose', { localAsnId: shared.id, remoteAsnId: own.id, status: 'OFFLINE' });
      const shows = async (expected: { placed: boolean; loose: boolean }) => {
        await expect(sessionRow(screen, placed.name)).toHaveCount(expected.placed ? 1 : 0, { timeout: 30_000 });
        await expect(sessionRow(screen, loose.name)).toHaveCount(expected.loose ? 1 : 0, { timeout: 30_000 });
      };

      await signInAsSupplier(app, screen);
      await app.open('/bgp/sessions');
      await pick(
        screen,
        screen.getByRole('combobox').filter({ hasText: 'All ASNs' }),
        `AS${shared.asn}`,
        `AS${shared.asn}`,
      );
      await shows({ placed: true, loose: true });
      await pick(
        screen,
        screen.getByRole('combobox').filter({ hasText: `AS${shared.asn}` }),
        asdot(own.asn) ?? `AS${own.asn}`,
        `AS${own.asn}`,
      );
      await shows({ placed: false, loose: true });

      await app.open(`/bgp/sessions?asnId=${shared.id}`);
      await pick(screen, screen.getByRole('combobox').filter({ hasText: 'All devices' }), device.name, device.name);
      await shows({ placed: true, loose: false });

      await app.open(`/bgp/sessions?asnId=${shared.id}`);
      await pick(screen, screen.getByRole('combobox').filter({ hasText: 'All zones' }), zone.name, zone.name);
      await shows({ placed: true, loose: false });

      await app.open(`/bgp/sessions?asnId=${shared.id}`);
      await pick(screen, screen.getByRole('combobox').filter({ hasText: 'All peer groups' }), group.name, group.name);
      await shows({ placed: true, loose: false });

      await app.open(`/bgp/sessions?asnId=${shared.id}`);
      await pick(screen, screen.getByRole('combobox').filter({ hasText: 'All statuses' }), 'Offline', 'Offline');
      await shows({ placed: false, loose: true });
      await agent.assert(`The list shows only ${loose.name}, and the filters read AS${shared.asn} and Offline.`);
    });
  },
);
