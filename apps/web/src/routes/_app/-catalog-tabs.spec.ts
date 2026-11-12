import {
  BGP_PEER_GROUP_TABS,
  BGP_SESSION_TABS,
  CABLE_TABS,
  CIRCUIT_TYPE_TABS,
  DEPLOYMENT_TABS,
  DEVICE_MODEL_TABS,
  INTERFACE_TABS,
  IP_ADDRESS_TABS,
  MANUFACTURER_TABS,
  PORT_TABS,
  PREFIX_LIST_TABS,
  PREFIX_TABS,
  PROVIDER_NETWORK_TABS,
  PROVIDER_TABS,
  RACK_ROLE_TABS,
} from '@repo/domain-ui/hooks/catalog-tabs';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CATALOGS = [
  { dir: 'bgp/peer-groups/$peerGroupId', tabs: BGP_PEER_GROUP_TABS },
  { dir: 'bgp/sessions/$sessionId', tabs: BGP_SESSION_TABS },
  { dir: 'bgp/prefix-lists/$prefixListId', tabs: PREFIX_LIST_TABS },
  { dir: 'circuits/circuit-types/$typeId', tabs: CIRCUIT_TYPE_TABS },
  { dir: 'circuits/providers/$providerId', tabs: PROVIDER_TABS },
  { dir: 'dcim/rack-roles/$roleId', tabs: RACK_ROLE_TABS },
  { dir: 'device-models/$modelId', tabs: DEVICE_MODEL_TABS },
  { dir: 'ipam/prefixes/$prefixId', tabs: PREFIX_TABS },
  { dir: 'manufacturers/$manufacturerId', tabs: MANUFACTURER_TABS },
  { dir: 'circuits/provider-networks/$networkId', tabs: PROVIDER_NETWORK_TABS },
  { dir: 'dcim/cables/$cableId', tabs: CABLE_TABS },
  { dir: 'dcim/console-ports/$portId', tabs: PORT_TABS },
  { dir: 'dcim/console-server-ports/$portId', tabs: PORT_TABS },
  { dir: 'dcim/front-ports/$portId', tabs: PORT_TABS },
  { dir: 'dcim/interfaces/$interfaceId', tabs: INTERFACE_TABS },
  { dir: 'dcim/power-outlets/$outletId', tabs: PORT_TABS },
  { dir: 'dcim/power-ports/$portId', tabs: PORT_TABS },
  { dir: 'dcim/rear-ports/$portId', tabs: PORT_TABS },
  { dir: 'deployments/$deploymentId', tabs: DEPLOYMENT_TABS },
  { dir: 'ipam/ip-addresses/$ipAddressId', tabs: IP_ADDRESS_TABS },
];

function routeSegments(dir: string): Set<string> {
  return new Set(
    readdirSync(join(import.meta.dirname, dir), { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('-'))
      .map((entry) => entry.name.replace(/\.tsx$/, ''))
      .map((name) => (name === 'index' ? '' : name)),
  );
}

describe.each(CATALOGS)('$dir tabs', ({ dir, tabs }) => {
  it('points every tab at a route file in that folder', () => {
    const segments = routeSegments(dir);
    for (const tab of tabs) {
      expect(segments, `no route for tab "${tab.name}"`).toContain(tab.segment);
    }
  });

  it('starts with the landing tab and ends with metadata', () => {
    expect(tabs[0]?.segment).toBe('');
    expect(tabs.at(-1)?.segment).toBe('metadata');
  });
});
