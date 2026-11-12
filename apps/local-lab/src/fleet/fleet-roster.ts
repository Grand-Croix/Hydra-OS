import { BadRequestException } from '@nestjs/common';

import type { BareMetalNode, FleetNodeSeed, NodeKind } from '@repo/local-lab-contract';

import { bmDeviceUuid, simDeviceUuid } from '../common/hub-client';

/** One addressable machine in the active fleet, in roster order — the index callers pin tests to. */
export interface RosterNode {
  name: string;
  kind: NodeKind;
  /** null for a dormant vm: the hub has not discovered it, so no Device row carries the index-derived id. */
  deviceId: string | null;
  pxeMac: string | null;
  bmcIp: string | null;
  zone: string | null;
  systemId?: string | null;
  /** A `seed: none` vm is defined powered off and left for the hub to discover, so it is never expected to run. */
  dormant: boolean;
}

export interface RosterVmNode {
  name: string;
  seed: FleetNodeSeed;
  data_mac: string;
}

export interface RosterSources {
  vmNodes: () => RosterVmNode[];
  baremetalNodes: () => BareMetalNode[];
}

const vmRoster = (sources: RosterSources): RosterNode[] =>
  sources.vmNodes().map((n, index): RosterNode => {
    const dormant = n.seed === 'none';
    return {
      name: n.name,
      kind: 'vm',
      deviceId: dormant ? null : simDeviceUuid(index),
      // a vm network-boots from its data NIC
      pxeMac: dormant ? null : n.data_mac,
      bmcIp: null,
      zone: null,
      systemId: null,
      dormant,
    };
  });

const bmRoster = (sources: RosterSources): RosterNode[] =>
  sources
    .baremetalNodes()
    // a blank PXE MAC has no derivable identity — every such machine would collide on one device id.
    .filter((n) => n.pxe_mac.trim() !== '')
    .map((n) => ({
      name: n.name,
      kind: 'baremetal',
      deviceId: bmDeviceUuid(n.pxe_mac),
      pxeMac: n.pxe_mac,
      bmcIp: n.bmc_ip || null,
      zone: n.zone ?? null,
      systemId: n.system_id,
      dormant: false,
    }));

/** VM rows first, then bare-metal rows; an empty roster is a plane that is off. */
export const resolveRoster = (sources: RosterSources): RosterNode[] => [...vmRoster(sources), ...bmRoster(sources)];

export const seededDeviceId = (node: RosterNode, purpose: string, nodeIndex?: number): string => {
  if (node.deviceId === null) {
    const position = nodeIndex === undefined ? '' : ` (index ${nodeIndex})`;
    throw new BadRequestException(
      `node '${node.name}'${position} is dormant (seed: none): the hub has not discovered it yet, so it has no device id to ${purpose}`,
    );
  }
  return node.deviceId;
};
