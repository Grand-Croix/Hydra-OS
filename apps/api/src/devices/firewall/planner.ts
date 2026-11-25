// DeviceContext -> FirewallRuleset. Rule order is load-bearing: evaluated
// top-to-bottom, so denies precede allows and defaults/enable come last.

import { InterfaceType, TagObjectType, ZoneNetworkType } from '@repo/database';
import type { DeviceContext, DeviceWithRelations, PrefixWithRelations } from '../device-context/device-context.types';
import { isEligibleInterface } from '../netplan/netplan-planner';
import { withoutDeprecatedIps } from '../netplan/network-plan';
import { planNetplan } from '../netplan/render/netplan';
import {
  HYDRA_DATACENTER_SUBNETS,
  NON_VPC_BLOCKED_PORTS,
  PUBLIC_ACCESS_PORTS,
  VPC_DRBD_PORT,
  VPC_INTERNAL_DENY_PORTS,
  VPC_NAT_EXTRA_SUBNETS,
  VPC_NAT_SERVICE,
  VPC_WIREGUARD_PORT,
  ZCTRL_NETWORK_ROLE_SLUGS,
} from './constants';
import type { FirewallBlock, FirewallRule, FirewallRuleset } from './types';

type DeviceInterface = DeviceWithRelations['interfaces'][number];

/** VPC-only derivations, from the device's zone controller prefixes + the `oob` tags. */
interface VpcDerivations {
  /** UFM HA DRBD sync sources: the OOB subnet + the device's primary zone controller subnet(s). */
  drbdSources: { cidr: string; label: string }[];
  /** The `oob`-tagged interface, or null. */
  oob: DeviceInterface | null;
  /** Containing prefix of the OOB interface's IP, or null. */
  oobPrefix: PrefixWithRelations | null;
  /** NAT egress interface (oob-upstream, VLAN-suffixed), or null. */
  natEgress: string | null;
  /** Zone controller prefixes not attached to the upstream, so a packet arriving there with one as its source is spoofed. */
  spoofedOnEgress: PrefixWithRelations[];
}

export function planFirewallRuleset(ctx: DeviceContext): FirewallRuleset {
  const isVpc = ctx.device.zone?.networkType === ZoneNetworkType.VPC;

  const zctrlPrefixes = deriveZctrlNetworkPrefixes(ctx);
  const zctrlInterfaceNames = deriveZctrlInterfaceNames(ctx);
  const overlayInterface = deriveOverlayVpnInterface(ctx);
  const vpc = isVpc ? deriveVpc(ctx, zctrlPrefixes) : null;

  const blocks: FirewallBlock[] = [
    buildRulesBlock({ zctrlPrefixes, zctrlInterfaceNames, overlayInterface, vpc }),
    buildDefaultsBlock(),
  ];

  if (vpc) {
    blocks.push(buildNatBlock(vpc));
  }

  return { deviceId: ctx.device.id, isVpc, blocks };
}

// mgmtOnly isn't excluded: VPC zone controllers flag their real NIC ports as mgmt, so only the ipmi name filter drops the BMC
/** Eligible (non-wt0/ipmi/virtual) interfaces. */
function eligibleInterfaces(ctx: DeviceContext) {
  return ctx.device.interfaces.filter((iface) => isEligibleInterface(iface));
}

/** A prefix counts as a "zone controller network" when its role slug is primary/management. */
function isZctrlRole(prefix: PrefixWithRelations): boolean {
  const slug = prefix.prefixRole?.slug;
  return !!slug && ZCTRL_NETWORK_ROLE_SLUGS.has(slug);
}

/** The OOB subnet: containing prefix of the oob-tagged interface's IPs; prefers the prefix with no zone
 * controller role when the interface also carries a zone controller IP, sorted by CIDR to stay deterministic. */
function oobPrefixOf(ctx: DeviceContext, iface: DeviceInterface): PrefixWithRelations | null {
  const byId = new Map<string, PrefixWithRelations>();
  for (const ip of iface.ipAddresses) {
    const prefix = ctx.prefixByIpId[ip.id];
    if (prefix) byId.set(prefix.id, prefix);
  }
  const candidates = [...byId.values()].sort((a, b) => a.prefix.localeCompare(b.prefix));
  const nonZctrl = candidates.filter((p) => !isZctrlRole(p));
  return nonZctrl[0] ?? candidates[0] ?? null;
}

/** The device's "zone controller networks": directly-attached prefixes (wt0/IPMI excluded) plus the prefixes
 * reached via `l3-route` IPs, primary/management role only, deduped and sorted by CIDR. */
function deriveZctrlNetworkPrefixes(ctx: DeviceContext): PrefixWithRelations[] {
  const selected = new Map<string, PrefixWithRelations>();
  const attachedIds = new Set<string>();

  for (const iface of eligibleInterfaces(ctx)) {
    for (const ip of iface.ipAddresses) {
      const prefix = ctx.prefixByIpId[ip.id];
      if (!prefix) continue;
      attachedIds.add(prefix.id);
      if (isZctrlRole(prefix)) selected.set(prefix.id, prefix);
    }
  }

  const prefixByCidr = new Map(ctx.ipam.prefixes.map((p) => [p.prefix, p]));
  for (const routeIp of ctx.ipam.l3RouteIps) {
    if (!attachedIds.has(routeIp.containingPrefixId)) continue;
    const routed = prefixByCidr.get(routeIp.routingPrefix);
    if (routed && isZctrlRole(routed)) selected.set(routed.id, routed);
  }

  return [...selected.values()].sort((a, b) => a.prefix.localeCompare(b.prefix));
}

/** The L3 interfaces netplan renders (VLAN subinterfaces, bond0): the netbird routed egress targets. */
function deriveZctrlInterfaceNames(ctx: DeviceContext): string[] {
  const network = planNetplan(withoutDeprecatedIps(ctx), 'deploy');
  const names = [
    ...Object.entries(network.ethernets),
    ...Object.entries(network.bonds ?? {}),
    ...Object.entries(network.vlans ?? {}),
  ].flatMap(([name, endpoint]) => (endpoint.addresses?.length ? [name] : []));
  return names.sort((a, b) => a.localeCompare(b));
}

/** Overlay VPN interface: VIRTUAL with no MAC (VLAN subinterfaces are VIRTUAL but carry a MAC, so
 * they're excluded). Ties prefer the conventional `wt0` name, else the first alphabetically, for determinism. */
function deriveOverlayVpnInterface(ctx: DeviceContext): string | null {
  const candidates = ctx.device.interfaces
    .filter((i) => i.type === InterfaceType.VIRTUAL && !i.macAddress)
    .sort((a, b) => a.name.localeCompare(b.name));
  const netbird = candidates.find((i) => i.name.toLowerCase() === 'wt0');
  return (netbird ?? candidates[0])?.name ?? null;
}

/** Eligible interface carrying tag `slug`; safe since oob/oob-upstream tags always sit on physical
 * ports, never wt0/IPMI. */
function interfaceTaggedWith(ctx: DeviceContext, slug: string): DeviceInterface | null {
  const taggedIds = new Set(
    ctx.tagAssignments
      .filter((a) => a.objectType === TagObjectType.INTERFACE && a.tag.slug === slug)
      .map((a) => a.objectId),
  );
  return eligibleInterfaces(ctx).find((iface) => taggedIds.has(iface.id)) ?? null;
}

/** The oob-upstream interface, `.vid`-suffixed when its prefix is VLAN-tagged. */
function deriveNatEgressInterface(ctx: DeviceContext, oobUpstream: DeviceInterface | null): string | null {
  if (!oobUpstream) return null;
  for (const ip of oobUpstream.ipAddresses) {
    const prefix = ctx.prefixByIpId[ip.id];
    if (prefix?.vlan) {
      return `${oobUpstream.name}.${prefix.vlan.vid}`;
    }
  }
  return oobUpstream.name;
}

/** BMC is the management-role subset; DRBD syncs from OOB + primary prefixes. */
function deriveVpc(ctx: DeviceContext, zctrlPrefixes: PrefixWithRelations[]): VpcDerivations {
  const primaryPrefixes = zctrlPrefixes.filter((p) => p.prefixRole?.slug === 'primary');

  const oob = interfaceTaggedWith(ctx, 'oob');
  const oobUpstream = interfaceTaggedWith(ctx, 'oob-upstream');
  const oobPrefix = oob ? oobPrefixOf(ctx, oob) : null;
  const natEgress = deriveNatEgressInterface(ctx, oobUpstream);
  const upstreamPrefixIds = new Set(oobUpstream?.ipAddresses.map((ip) => ctx.prefixByIpId[ip.id]?.id));
  const spoofedOnEgress = natEgress ? zctrlPrefixes.filter((p) => !upstreamPrefixIds.has(p.id)) : [];

  const drbdSources: { cidr: string; label: string }[] = [];
  if (oobPrefix) drbdSources.push({ cidr: oobPrefix.prefix, label: 'OOB' });
  // The label is rendered into a ufw rule comment on devices; it must keep its bytes.
  for (const p of primaryPrefixes) {
    drbdSources.push({ cidr: p.prefix, label: 'Bridge Primary' });
  }

  return { drbdSources, oob, oobPrefix, natEgress, spoofedOnEgress };
}

interface RulesBlockInput {
  zctrlPrefixes: PrefixWithRelations[];
  zctrlInterfaceNames: string[];
  /** Overlay VPN interface name (WireGuard/NetBird), or null when absent. */
  overlayInterface: string | null;
  vpc: VpcDerivations | null;
}

function buildRulesBlock({
  zctrlPrefixes,
  zctrlInterfaceNames,
  overlayInterface,
  vpc,
}: RulesBlockInput): FirewallBlock {
  const rules: FirewallRule[] = [];

  // Reset to a clean state first, so applying the full ruleset is idempotent.
  rules.push({ kind: 'reset', comment: 'Reset to a clean state before applying' });

  // Deny internal service ports from each zone controller network (attached + routed L3).
  // VPC additionally blocks CIFS/NetBIOS.
  const blockedPorts = vpc ? VPC_INTERNAL_DENY_PORTS : NON_VPC_BLOCKED_PORTS;
  for (const prefix of zctrlPrefixes) {
    for (const { port, comment } of blockedPorts) {
      rules.push({
        kind: 'from',
        action: 'deny',
        src: prefix.prefix,
        port,
        proto: 'tcp',
        comment: `${vpc ? 'VPC - ' : ''}Block ${comment} from ${prefix.prefix}`,
      });
    }
  }

  // VPC: drop internal sources arriving on the upstream before the allows below accept them, as dcc's `! -i WAN` does.
  if (vpc?.natEgress) {
    for (const prefix of vpc.spoofedOnEgress) {
      rules.push({
        kind: 'from',
        action: 'deny',
        iface: vpc.natEgress,
        src: prefix.prefix,
        comment: `VPC - Anti-spoof ${prefix.prefix} on upstream`,
      });
    }
  }

  // Allow zone controller networks (attached + routed L3).
  for (const prefix of zctrlPrefixes) {
    rules.push({
      kind: 'from',
      action: 'allow',
      src: prefix.prefix,
      comment: `${prefix.prefixRole?.slug ?? 'Unknown'} network`,
    });
  }

  // Allow all from Hydra datacenter.
  for (const src of HYDRA_DATACENTER_SUBNETS) {
    rules.push({ kind: 'from', action: 'allow', src, comment: 'Hydra DC' });
  }

  // Overlay VPN (WireGuard/NetBird): incoming + routed to each zone controller interface.
  if (overlayInterface) {
    rules.push({ kind: 'interface', action: 'allow', direction: 'in', iface: overlayInterface, comment: 'Netbird' });
    for (const iface of zctrlInterfaceNames) {
      rules.push({ kind: 'route', action: 'allow', inIface: overlayInterface, outIface: iface, comment: 'Netbird' });
    }
  }

  // VPC: UFM HA DRBD sync.
  if (vpc) {
    for (const { cidr, label } of vpc.drbdSources) {
      rules.push({
        kind: 'from',
        action: 'allow',
        src: cidr,
        port: VPC_DRBD_PORT,
        proto: 'tcp',
        comment: `VPC - UFM HA DRBD sync from ${label}`,
      });
    }
  }

  // VPC: netbird wireguard on the upstream, so peers connect directly rather than via relay.
  if (vpc?.natEgress) {
    rules.push({
      kind: 'interface',
      action: 'allow',
      direction: 'in',
      iface: vpc.natEgress,
      port: VPC_WIREGUARD_PORT,
      proto: 'udp',
      comment: 'VPC - NetBird WireGuard',
    });
  }

  // Public access ports.
  for (const { port, comment } of PUBLIC_ACCESS_PORTS) {
    rules.push({ kind: 'port', action: 'allow', port, proto: 'tcp', comment });
  }

  return {
    id: 'firewall-rules',
    title: 'Firewall Rules',
    vpcOnly: false,
    description:
      'Resets to a clean state, then applies rules in order. Denies precede allows; rules are evaluated top-to-bottom.',
    rules,
  };
}

function buildDefaultsBlock(): FirewallBlock {
  return {
    id: 'firewall-defaults',
    title: 'Defaults & Enable',
    vpcOnly: false,
    description:
      'Default chain policies, IP forwarding, logging, and enabling the firewall. Apply after the rules above.',
    rules: [
      { kind: 'default', direction: 'incoming', policy: 'deny' },
      { kind: 'default', direction: 'outgoing', policy: 'allow' },
      { kind: 'default', direction: 'routed', policy: 'allow' },
      { kind: 'sysctl', key: 'net.ipv4.ip_forward', value: '1', comment: 'Enable IP forwarding for routed traffic' },
      // the netbird route rules are emitted for both families; ip6 forwarding is off by default
      {
        kind: 'sysctl',
        key: 'net.ipv6.conf.all.forwarding',
        value: '1',
        comment: 'Enable IPv6 forwarding for routed traffic',
      },
      { kind: 'logging', comment: 'Enable firewall logging' },
      { kind: 'enable' },
    ],
  };
}

/** VPC NAT + FORWARD, masquerading the OOB subnet (plus extras) out the upstream interface. Renders
 * empty-with-a-warning when oob tags are missing, so misconfiguration surfaces in the admin preview. */
function buildNatBlock(vpc: VpcDerivations): FirewallBlock {
  const base = {
    id: 'nat-forwarding',
    title: 'NAT & Forwarding (VPC)',
    vpcOnly: true,
  } as const;

  if (!vpc.natEgress || !vpc.oob || !vpc.oobPrefix) {
    // Name the specific missing input so the admin warning is actionable
    // rather than a generic "no commands".
    const missing: string[] = [];
    if (!vpc.oob) missing.push('no interface tagged `oob`');
    if (!vpc.natEgress) missing.push('no interface tagged `oob-upstream`');
    // oobPrefix only resolves once an oob interface exists; skip it as redundant
    // when the oob tag itself is what's missing.
    if (vpc.oob && !vpc.oobPrefix) missing.push("the `oob` interface's IP has no containing prefix in IPAM");
    return {
      ...base,
      description: `VPC network, but NAT/forwarding can't be rendered: ${missing.join('; ')}. Tag the OOB and upstream interfaces (and confirm the OOB subnet exists in IPAM), then re-render.`,
      rules: [],
    };
  }

  const egress = vpc.natEgress;
  const natCidrs = [...new Set([vpc.oobPrefix.prefix, ...VPC_NAT_EXTRA_SUBNETS])];

  const natRules: FirewallRule[] = [];
  for (const cidr of natCidrs) {
    natRules.push({
      kind: 'iptables',
      table: 'nat',
      chain: 'POSTROUTING',
      rule: `-s ${cidr} ! -d ${cidr} -o ${egress} -j MASQUERADE`,
      comment: `NAT masquerade for ${cidr}`,
    });
    // copied from datacenter-control-center tools/bridge-firewall: inserted at the FORWARD head since docker forces a
    // DROP policy, and matched on the subnet alone since it can arrive on a non-`oob` interface via an L3 switch
    natRules.push({
      kind: 'iptables',
      chain: 'FORWARD',
      insertAt: 1,
      rule: `-s ${cidr} -j ACCEPT`,
      comment: `Forward ${cidr} out`,
    });
    natRules.push({
      kind: 'iptables',
      chain: 'FORWARD',
      insertAt: 1,
      rule: `-d ${cidr} -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT`,
      comment: `Forward established return for ${cidr}`,
    });
  }

  return {
    ...base,
    description: `NAT masquerade and FORWARD rules for ${natCidrs.join(', ')}, egressing ${egress}. Always raw iptables — ufw cannot express them. Installed as the ${VPC_NAT_SERVICE} systemd service, ordered after docker and netbird since both flush iptables at boot; FORWARD accepts go at the chain head because docker forces its policy to DROP.`,
    rules: [
      {
        kind: 'boot-script',
        name: VPC_NAT_SERVICE,
        rules: natRules,
        // Written as the Description= of a unit file on devices; it must keep its bytes.
        comment: 'Hydra bridge VPC NAT (reapplied after docker/netbird)',
      },
    ],
  };
}
