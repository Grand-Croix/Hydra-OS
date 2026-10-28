import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EntityChip, type EntityKind } from '../entity-chip';

window.scrollTo = vi.fn();

const LINKED: ReadonlyArray<readonly [EntityKind, string]> = [
  ['zone', '/dcim/zones/abc'],
  ['rack', '/dcim/racks/abc'],
  ['rackRole', '/dcim/rack-roles/abc'],
  ['server', '/dcim/servers/abc'],
  ['switch', '/dcim/switches/abc'],
  ['router', '/dcim/routers/abc'],
  ['pdu', '/dcim/pdus/abc'],
  ['cdu', '/dcim/cdus/abc'],
  ['patchPanel', '/dcim/patch-panels/abc'],
  ['rackBrush', '/dcim/rack-brushes/abc'],
  ['bridge', '/dcim/bridges/abc'],
  ['deviceModel', '/device-models/abc'],
  ['interface', '/dcim/interfaces/abc'],
  ['consolePort', '/dcim/console-ports/abc'],
  ['consoleServerPort', '/dcim/console-server-ports/abc'],
  ['powerPort', '/dcim/power-ports/abc'],
  ['powerOutlet', '/dcim/power-outlets/abc'],
  ['frontPort', '/dcim/front-ports/abc'],
  ['rearPort', '/dcim/rear-ports/abc'],
  ['cable', '/dcim/cables/abc'],
  ['ipAddress', '/ipam/ip-addresses/abc'],
  ['prefix', '/ipam/prefixes/abc'],
  ['ipRange', '/ipam/ip-ranges/abc'],
  ['vlan', '/ipam/vlans/abc'],
  ['vlanGroup', '/ipam/vlan-groups/abc'],
  ['vrf', '/ipam/vrfs/abc'],
  ['asn', '/ipam/asns/abc'],
  ['ipamRole', '/ipam/roles/abc'],
  ['gateway', '/ipam/gateways/abc'],
  ['circuit', '/circuits/circuits/abc'],
  ['circuitType', '/circuits/circuit-types/abc'],
  ['provider', '/circuits/providers/abc'],
  ['providerNetwork', '/circuits/provider-networks/abc'],
  ['bgpSession', '/bgp/sessions/abc'],
  ['peerGroup', '/bgp/peer-groups/abc'],
  ['prefixList', '/bgp/prefix-lists/abc'],
  ['tag', '/tags/abc'],
  ['manufacturer', '/manufacturers/abc'],
  ['region', '/dcim/regions/abc'],
  ['facility', '/dcim/facilities/abc'],
];

const UNLINKED: ReadonlyArray<EntityKind> = ['device', 'colocation', 'cluster', 'organization'];

describe('EntityChip', () => {
  it('links every kind with a page to that page', async () => {
    const rootRoute = createRootRoute({
      component: () => (
        <>
          {LINKED.map(([kind]) => (
            <EntityChip key={kind} kind={kind} id="abc" label={kind} />
          ))}
        </>
      ),
    });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
    render(<RouterProvider router={router} />);

    await screen.findByText('zone');
    const hrefByLabel = new Map(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]));
    expect(hrefByLabel.size).toBe(LINKED.length);
    for (const [kind, href] of LINKED) {
      expect(hrefByLabel.get(kind)).toBe(href);
    }
  });

  it('renders kinds without a page as plain chips', () => {
    render(
      <>
        {UNLINKED.map((kind) => (
          <EntityChip key={kind} kind={kind} id="abc" label={kind} />
        ))}
      </>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    for (const kind of UNLINKED) {
      expect(screen.getByText(kind)).toBeInTheDocument();
    }
  });
});
