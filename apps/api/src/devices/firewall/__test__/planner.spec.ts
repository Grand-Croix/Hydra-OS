/** Golden tests for the firewall renderer: synthetic `DeviceContext` in, serialized commands out.
 * Covers non-VPC, VPC, VPC missing OOB tags, routed L3, and both dialects. */
import { DeviceRole, InterfaceType, PrefixStatus, TagObjectType, ZoneNetworkType } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceContext } from '../../device-context/device-context.types';
import { serializeRule } from '../builders';
import { planFirewallRuleset } from '../planner';
import type { FirewallFormat } from '../types';

// HYDRA_DATACENTER_SUBNETS is env-sourced and empty by default (see constants.ts); fix a fixture CIDR here.
vi.mock('../constants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../constants')>()),
  HYDRA_DATACENTER_SUBNETS: ['203.0.113.0/24'],
}));

// Fixture helpers

interface IpFix {
  id: string;
  address: string;
  /** Prefix id this IP resolves to (registered in prefixByIpId). */
  prefixId?: string;
}
interface IfaceFix {
  name: string;
  type?: InterfaceType;
  /** MAC address; omit for MAC-less interfaces (e.g. a WireGuard overlay). */
  mac?: string | null;
  /** The management-only flag; VPC zone controllers set it on their real NIC ports too. */
  mgmtOnly?: boolean;
  ips?: IpFix[];
  /** Tag slugs assigned to this interface (e.g. 'oob-upstream'). */
  tags?: string[];
}
interface PrefixFix {
  id: string;
  cidr: string;
  /** prefixRole (IpamPrefixVlanRole) slug — drives all zone controller and VPC classification. */
  roleSlug?: string;
  vlanVid?: number;
  bonded?: boolean;
}
interface L3Fix {
  id: string;
  address: string;
  routingPrefix: string;
  containingPrefixId: string;
}
interface CtxFix {
  networkType?: ZoneNetworkType;
  interfaces: IfaceFix[];
  prefixes?: PrefixFix[];
  l3RouteIps?: L3Fix[];
}

function buildContext(fix: CtxFix): DeviceContext {
  const prefixObjs = (fix.prefixes ?? []).map(
    (p) =>
      ({
        id: p.id,
        prefix: p.cidr,
        organizationId: 'org-1',
        status: PrefixStatus.ACTIVE,
        role: null,
        zoneId: null,
        vlan: p.vlanVid
          ? { id: `vlan-${p.vlanVid}`, vid: p.vlanVid, name: `vlan${p.vlanVid}`, tagBridges: true, tagServers: false }
          : null,
        prefixRole: p.roleSlug ? { id: `role-${p.roleSlug}`, slug: p.roleSlug, name: p.roleSlug } : null,
        gateways: [],
        bondParameters: p.bonded ? { mode: '802.3ad' } : null,
        vlanId: null,
        vrf: null,
      }) as unknown as DeviceContext['ipam']['prefixes'][number],
  );
  const prefixById = new Map(prefixObjs.map((p) => [p.id, p]));

  const prefixByIpId: DeviceContext['prefixByIpId'] = {};
  const tagAssignments: DeviceContext['tagAssignments'] = [];

  const interfaces = fix.interfaces.map((iface, idx) => {
    const id = `iface-${idx}`;
    const ips = (iface.ips ?? []).map((ip) => {
      if (ip.prefixId) prefixByIpId[ip.id] = prefixById.get(ip.prefixId) ?? null;
      return { id: ip.id, address: ip.address, routingPrefix: null };
    });
    for (const slug of iface.tags ?? []) {
      tagAssignments.push({
        tagId: `tag-${slug}`,
        objectType: TagObjectType.INTERFACE,
        objectId: id,
        tag: { id: `tag-${slug}`, slug, name: slug },
      } as unknown as DeviceContext['tagAssignments'][number]);
    }
    return {
      id,
      name: iface.name,
      type: iface.type ?? InterfaceType.ETHERNET_1G,
      macAddress:
        iface.mac !== undefined
          ? iface.mac
          : iface.type === InterfaceType.VIRTUAL
            ? null
            : `aa:00:00:00:00:${idx.toString(16).padStart(2, '0')}`,
      mgmtOnly: iface.mgmtOnly ?? false,
      enabled: true,
      ipAddresses: ips,
    } as unknown as DeviceContext['device']['interfaces'][number];
  });

  const device = {
    id: 'device-1',
    name: 'zctrl-1',
    role: DeviceRole.Bridge,
    zone: { id: 'zone-1', networkType: fix.networkType ?? ZoneNetworkType.FLAT },
    interfaces,
  } as unknown as DeviceContext['device'];

  return {
    device,
    ipam: {
      prefixes: prefixObjs,
      gateways: [],
      vlans: [],
      vrfs: [],
      l3RouteIps: (fix.l3RouteIps ?? []) as unknown as DeviceContext['ipam']['l3RouteIps'],
      vrfPrefixes: [],
    },
    cabledInterfaceIds: interfaces.map((iface) => iface.id),
    tagAssignments,
    prefixByIpId,
  };
}

function block(ctx: DeviceContext, id: string, format: FirewallFormat = 'ufw') {
  const ruleset = planFirewallRuleset(ctx);
  const found = ruleset.blocks.find((b) => b.id === id);
  if (!found) throw new Error(`block ${id} not found`);
  return { ruleset, block: found, text: found.rules.map((rule) => serializeRule(rule, format)).join('\n') };
}

function routeRules(ctx: DeviceContext) {
  return block(ctx, 'firewall-rules')
    .text.split('\n')
    .filter((line) => line.startsWith('ufw route'));
}

// A non-VPC zone controller attached to one primary prefix, with a WireGuard overlay
// interface (VIRTUAL, no MAC) that the netbird rules key off.
const NON_VPC: CtxFix = {
  interfaces: [
    { name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-primary' }] },
    { name: 'wt0', type: InterfaceType.VIRTUAL },
  ],
  prefixes: [{ id: 'p-primary', cidr: '10.0.0.0/24', roleSlug: 'primary' }],
};

// subnets classified by prefixRole.slug (management = BMC, primary = DRBD source); OOB is the `oob` interface's
// prefix, NAT'd out `oob-upstream`. The zone's VPC type only gates whether these rule types are emitted
const VPC: CtxFix = {
  networkType: ZoneNetworkType.VPC,
  interfaces: [
    { name: 'enp1s0', ips: [{ id: 'ip-b', address: '10.2.0.5/16', prefixId: 'p-zctrl' }] },
    { name: 'enp2s0', ips: [{ id: 'ip-m', address: '10.3.0.5/16', prefixId: 'p-bmc' }] },
    { name: 'eno2', tags: ['oob'], ips: [{ id: 'ip-o', address: '10.100.0.2/16', prefixId: 'p-oob' }] },
    { name: 'eno1', tags: ['oob-upstream'], ips: [{ id: 'ip-u', address: '172.16.0.2/24', prefixId: 'p-up' }] },
  ],
  prefixes: [
    { id: 'p-zctrl', cidr: '10.2.0.0/16', roleSlug: 'primary' },
    { id: 'p-bmc', cidr: '10.3.0.0/16', roleSlug: 'management' },
    { id: 'p-oob', cidr: '10.100.0.0/16' },
    { id: 'p-up', cidr: '172.16.0.0/24' },
  ],
};

// ---------------------------------------------------------------------------

describe('planFirewallRuleset — non-VPC', () => {
  it('emits SSH, zone-controller-network deny+allow, hydra DC, netbird, and public ports', () => {
    const { ruleset, text } = block(buildContext(NON_VPC), 'firewall-rules');

    expect(ruleset.isVpc).toBe(false);
    expect(text).toContain(
      "ufw deny from 10.0.0.0/24 to any port 8080 proto tcp comment 'Block UFM REST API Internal from 10.0.0.0/24'",
    );
    expect(text).toContain("ufw allow from 10.0.0.0/24 comment 'primary network'");
    expect(text).toContain("ufw allow from 203.0.113.0/24 comment 'Hydra DC'");
    expect(text).toContain("ufw allow in on wt0 comment 'Netbird'");
    expect(text).toContain("ufw route allow in on wt0 out on enp1s0 comment 'Netbird'");
    expect(text).toContain("ufw allow 22/tcp comment 'SSH access'");
  });

  it('admits NetBird-tunneled traffic only via the overlay interface rule, with no CIDR-based allow', () => {
    // NetBird's range API 503s when the account uses the default (non-custom) range; the interface
    // rule needs no such lookup and is the stronger boundary — traffic must arrive over the tunnel.
    const { text } = block(buildContext(NON_VPC), 'firewall-rules');
    expect(text).not.toContain('Hydra NetBird');
    expect(text).not.toContain('100.64.0.0/10');
  });

  it('does not block CIFS/NetBIOS on a non-VPC zone controller (those are VPC-only denies)', () => {
    const { text } = block(buildContext(NON_VPC), 'firewall-rules');
    expect(text).not.toContain('port 445');
    expect(text).not.toContain('port 139');
  });

  it('leads the ruleset with a forced reset', () => {
    const { block: rulesBlock } = block(buildContext(NON_VPC), 'firewall-rules');
    expect(serializeRule(rulesBlock.rules[0])).toBe('ufw --force reset');
  });

  it('orders the deny before the allow for the same zone-controller network', () => {
    const { text } = block(buildContext(NON_VPC), 'firewall-rules');
    const denyIdx = text.indexOf('ufw deny from 10.0.0.0/24');
    const allowIdx = text.indexOf('ufw allow from 10.0.0.0/24');
    expect(denyIdx).toBeGreaterThanOrEqual(0);
    expect(allowIdx).toBeGreaterThan(denyIdx);
  });

  it('emits defaults + enable and no NAT block', () => {
    const ctx = buildContext(NON_VPC);
    const { ruleset } = block(ctx, 'firewall-rules');
    expect(ruleset.blocks.some((b) => b.id === 'nat-forwarding')).toBe(false);

    const { text } = block(ctx, 'firewall-defaults');
    expect(text).toContain('ufw default deny incoming');
    expect(text).toContain('ufw default allow outgoing');
    expect(text).toContain('ufw default allow routed');
    expect(text).toContain('sysctl -w net.ipv4.ip_forward=1');
    // without it the kernel drops routed ipv6 even though the ip6 FORWARD rules allow it
    expect(text).toContain('sysctl -w net.ipv6.conf.all.forwarding=1');
    expect(text).toContain('ufw --force enable');
  });

  it('derives the overlay VPN interface by shape (VIRTUAL + no MAC), not by name', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-primary' }] },
        // VLAN subinterface: VIRTUAL but has a MAC -> not the overlay.
        { name: 'bond0.100', type: InterfaceType.VIRTUAL, mac: 'aa:bb:cc:dd:ee:ff' },
        // Overlay: VIRTUAL, no MAC, arbitrarily named (not "wt0").
        { name: 'ng-tunnel', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [{ id: 'p-primary', cidr: '10.0.0.0/24', roleSlug: 'primary' }],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).toContain('ufw allow in on ng-tunnel');
    expect(text).not.toContain('in on bond0.100');
  });

  it('excludes wt0 and IPMI interfaces from zone-controller networks', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'wt0', type: InterfaceType.VIRTUAL, ips: [{ id: 'ip-wt', address: '100.64.0.1/16' }] },
        { name: 'IPMI', ips: [{ id: 'ip-ipmi', address: '10.0.0.9/24', prefixId: 'p-primary' }] },
        { name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-primary' }] },
      ],
      prefixes: [{ id: 'p-primary', cidr: '10.0.0.0/24', roleSlug: 'primary' }],
    });
    const { text } = block(ctx, 'firewall-rules');
    // the VIRTUAL wt0 is the overlay in-interface; routed only to the eligible
    // physical interface, never wt0/IPMI as an out-interface
    expect(text).toContain('ufw route allow in on wt0 out on enp1s0');
    expect(text).not.toContain('out on IPMI');
    expect(text).not.toContain('out on wt0');
  });

  // eth3/eth4 carry the zone controller networks but are flagged mgmt like the BMC
  it('keeps mgmt-flagged zone-controller ports in the zone-controller rules, dropping only the ipmi-named BMC', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'eth3', mgmtOnly: true, ips: [{ id: 'ip-p', address: '10.2.0.2/16', prefixId: 'p-primary' }] },
        { name: 'eth4', mgmtOnly: true, ips: [{ id: 'ip-m', address: '10.100.0.1/16', prefixId: 'p-mgmt' }] },
        { name: 'IPMI', mgmtOnly: true, ips: [{ id: 'ip-bmc', address: '10.100.0.245/16', prefixId: 'p-mgmt' }] },
        { name: 'wt0', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [
        { id: 'p-primary', cidr: '10.2.0.0/16', roleSlug: 'primary' },
        { id: 'p-mgmt', cidr: '10.100.0.0/16', roleSlug: 'management' },
      ],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).toContain("ufw allow from 10.2.0.0/16 comment 'primary network'");
    expect(text).toContain("ufw allow from 10.100.0.0/16 comment 'management network'");
    expect(text).toContain('ufw route allow in on wt0 out on eth3');
    expect(text).toContain('ufw route allow in on wt0 out on eth4');
    expect(text).not.toContain('out on IPMI');
  });

  it('routes netbird to the vlan subinterface netplan renders, not its parent', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'eno2', ips: [{ id: 'ip-p', address: '10.100.28.1/22', prefixId: 'p-201' }] },
        { name: 'eno8', ips: [{ id: 'ip-m', address: '10.100.24.1/22', prefixId: 'p-200' }] },
        { name: 'wt0', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [
        { id: 'p-201', cidr: '10.100.28.0/22', roleSlug: 'primary', vlanVid: 201 },
        { id: 'p-200', cidr: '10.100.24.0/22', roleSlug: 'management', vlanVid: 200 },
      ],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).toContain('ufw route allow in on wt0 out on eno2.201');
    expect(text).toContain('ufw route allow in on wt0 out on eno8.200');
    expect(text).not.toMatch(/out on eno[28]( |$)/m);
  });

  it('routes netbird to bond0 for bonded ports while tagged non-members keep their own subinterface', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'eno1', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-bond' }] },
        { name: 'eno2', ips: [{ id: 'ip-2', address: '10.0.0.6/24', prefixId: 'p-bond' }] },
        { name: 'eno3', ips: [{ id: 'ip-3', address: '10.1.0.5/24', prefixId: 'p-tag' }] },
        { name: 'eno4', ips: [{ id: 'ip-4', address: '10.1.0.6/24', prefixId: 'p-tag' }] },
        { name: 'wt0', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [
        { id: 'p-bond', cidr: '10.0.0.0/24', roleSlug: 'primary', bonded: true },
        { id: 'p-tag', cidr: '10.1.0.0/24', roleSlug: 'management', vlanVid: 300 },
      ],
    });
    expect(routeRules(ctx)).toEqual([
      "ufw route allow in on wt0 out on bond0 comment 'Netbird'",
      "ufw route allow in on wt0 out on eno3.300 comment 'Netbird'",
      "ufw route allow in on wt0 out on eno4.300 comment 'Netbird'",
    ]);
  });

  it('routes netbird to bond0.<vid> when the bond itself carries a tagged prefix', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'eno1', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-bond' }] },
        { name: 'eno2', ips: [{ id: 'ip-2', address: '10.0.0.6/24', prefixId: 'p-bond' }] },
        { name: 'wt0', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [{ id: 'p-bond', cidr: '10.0.0.0/24', roleSlug: 'primary', bonded: true, vlanVid: 201 }],
    });
    expect(routeRules(ctx)).toEqual(["ufw route allow in on wt0 out on bond0.201 comment 'Netbird'"]);
  });

  it('skips a MAC-less NIC netplan cannot match', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'eno2', ips: [{ id: 'ip-p', address: '10.100.28.1/22', prefixId: 'p-primary' }] },
        { name: 'eno3', mac: null, ips: [{ id: 'ip-n', address: '10.100.32.1/22', prefixId: 'p-nomac' }] },
        { name: 'wt0', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [
        { id: 'p-primary', cidr: '10.100.28.0/22', roleSlug: 'primary' },
        { id: 'p-nomac', cidr: '10.100.32.0/22', roleSlug: 'management' },
      ],
    });
    expect(routeRules(ctx)).toEqual(["ufw route allow in on wt0 out on eno2 comment 'Netbird'"]);
  });

  it('prefers the conventional wt0 overlay when several VIRTUAL no-MAC interfaces exist', () => {
    const ctx = buildContext({
      interfaces: [
        { name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-primary' }] },
        // Both qualify by shape; wt0 must win regardless of ordering (it sorts last).
        { name: 'ng-tunnel', type: InterfaceType.VIRTUAL },
        { name: 'wt0', type: InterfaceType.VIRTUAL },
      ],
      prefixes: [{ id: 'p-primary', cidr: '10.0.0.0/24', roleSlug: 'primary' }],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).toContain('ufw allow in on wt0');
    expect(text).not.toContain('in on ng-tunnel');
  });

  it('ignores an attached prefix whose role is neither primary nor management', () => {
    const ctx = buildContext({
      interfaces: [{ name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.7.0.5/24', prefixId: 'p-cust' }] }],
      prefixes: [{ id: 'p-cust', cidr: '10.7.0.0/24', roleSlug: 'customer' }],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).not.toContain('10.7.0.0/24');
  });
});

describe('planFirewallRuleset — routed L3 subnets', () => {
  it('treats a routed prefix (primary/management) as a zone-controller network', () => {
    const ctx = buildContext({
      interfaces: [{ name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-attached' }] }],
      prefixes: [
        { id: 'p-attached', cidr: '10.0.0.0/24', roleSlug: 'primary' },
        { id: 'p-routed', cidr: '10.50.0.0/24', roleSlug: 'management' },
      ],
      l3RouteIps: [
        { id: 'l3-1', address: '10.0.0.250', routingPrefix: '10.50.0.0/24', containingPrefixId: 'p-attached' },
      ],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).toContain('ufw deny from 10.50.0.0/24 to any port 8080 proto tcp');
    expect(text).toContain("ufw allow from 10.50.0.0/24 comment 'management network'");
  });

  it('ignores a routed prefix whose role is not primary/management', () => {
    const ctx = buildContext({
      interfaces: [{ name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.0.0.5/24', prefixId: 'p-attached' }] }],
      prefixes: [
        { id: 'p-attached', cidr: '10.0.0.0/24', roleSlug: 'primary' },
        { id: 'p-routed', cidr: '10.60.0.0/24', roleSlug: 'customer' },
      ],
      l3RouteIps: [
        { id: 'l3-1', address: '10.0.0.250', routingPrefix: '10.60.0.0/24', containingPrefixId: 'p-attached' },
      ],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).not.toContain('10.60.0.0/24');
  });
});

describe('planFirewallRuleset — VPC', () => {
  it('allows all traffic from each zone-controller network (primary + management) and marks isVpc', () => {
    const { ruleset, text } = block(buildContext(VPC), 'firewall-rules');
    expect(ruleset.isVpc).toBe(true);
    expect(text).toContain("ufw allow from 10.2.0.0/16 comment 'primary network'");
    expect(text).toContain("ufw allow from 10.3.0.0/16 comment 'management network'");
    // OOB and upstream prefixes carry no zone controller role, so they are not allowed as networks.
    expect(text).not.toContain('ufw allow from 10.100.0.0/16 comment');
    expect(text).not.toContain('172.16.0.0/24');
  });

  it('denies CIFS and internal ports from every zone-controller subnet, BMC included, as datacenter-control-center does', () => {
    const { text } = block(buildContext(VPC), 'firewall-rules');
    expect(text).toContain(
      "ufw deny from 10.3.0.0/16 to any port 445 proto tcp comment 'VPC - Block CIFS/SMB from 10.3.0.0/16'",
    );
    expect(text).toContain(
      "ufw deny from 10.2.0.0/16 to any port 8080 proto tcp comment 'VPC - Block UFM REST API Internal from 10.2.0.0/16'",
    );
    // an allow-back ahead of the deny would win first-match and reopen CIFS to the BMC subnet
    expect(text).not.toContain('ufw allow from 10.3.0.0/16 to any port 445');
  });

  it('opens only SSH to the public on both VPC and non-VPC zone controllers', () => {
    const expectedPortRules = [{ kind: 'port', action: 'allow', port: '22', proto: 'tcp', comment: 'SSH access' }];
    expect(block(buildContext(VPC), 'firewall-rules').block.rules.filter((r) => r.kind === 'port')).toEqual(
      expectedPortRules,
    );
    expect(block(buildContext(NON_VPC), 'firewall-rules').block.rules.filter((r) => r.kind === 'port')).toEqual(
      expectedPortRules,
    );
  });

  it('opens the netbird wireguard port on the upstream, so peers need no relay', () => {
    const { text } = block(buildContext(VPC), 'firewall-rules');
    expect(text).toContain("ufw allow in on eno1 to any port 51820 proto udp comment 'VPC - NetBird WireGuard'");
    expect(block(buildContext(NON_VPC), 'firewall-rules').text).not.toContain('51820');
  });

  it('emits DRBD sync from the OOB subnet and the primary zone-controller subnet', () => {
    const { text } = block(buildContext(VPC), 'firewall-rules');
    expect(text).toContain(
      "ufw allow from 10.100.0.0/16 to any port 7788 proto tcp comment 'VPC - UFM HA DRBD sync from OOB'",
    );
    expect(text).toContain(
      "ufw allow from 10.2.0.0/16 to any port 7788 proto tcp comment 'VPC - UFM HA DRBD sync from Bridge Primary'",
    );
  });

  it('masquerades the OOB subnet and 10.11.0.0/16 out the oob-upstream interface with idempotent FORWARD rules', () => {
    const { block: nat, text } = block(buildContext(VPC), 'nat-forwarding');
    expect(nat.vpcOnly).toBe(true);
    // delete-then-add so re-running the script does not stack duplicate rules
    expect(text).toContain(
      'iptables -t nat -D POSTROUTING -s 10.100.0.0/16 ! -d 10.100.0.0/16 -o eno1 -j MASQUERADE 2>/dev/null; ' +
        'iptables -t nat -A POSTROUTING -s 10.100.0.0/16 ! -d 10.100.0.0/16 -o eno1 -j MASQUERADE',
    );
    // inserted at the head of FORWARD, never appended: docker owns that chain and
    // forces its policy to DROP, so an appended accept would never be reached
    expect(text).toContain(
      'iptables -D FORWARD -s 10.100.0.0/16 -j ACCEPT 2>/dev/null; ' +
        'iptables -I FORWARD 1 -s 10.100.0.0/16 -j ACCEPT',
    );
    expect(text).toContain(
      'iptables -D FORWARD -d 10.100.0.0/16 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT 2>/dev/null; ' +
        'iptables -I FORWARD 1 -d 10.100.0.0/16 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT',
    );
    expect(text).toContain('-s 10.11.0.0/16 ! -d 10.11.0.0/16 -o eno1 -j MASQUERADE');
    expect(text).toContain('iptables -I FORWARD 1 -s 10.11.0.0/16 -j ACCEPT');
  });

  it('reapplies NAT from a systemd unit ordered after docker and netbird, since both flush iptables at boot', () => {
    // netfilter-persistent restores before those services start, so its rules would be wiped
    const { text } = block(buildContext(VPC), 'nat-forwarding');
    expect(text).toContain("cat > /usr/local/sbin/hydra-bridge-nat.sh <<'EOF'");
    // after netfilter-persistent too: its iptables-restore flushes the nat table it loads
    expect(text).toContain('After=docker.service netbird.service network-online.target netfilter-persistent.service');
    expect(text).toContain('ExecStart=/usr/local/sbin/hydra-bridge-nat.sh');
    // the unit description is written to the device, so its bytes are pinned
    expect(text).toContain('Description=Hydra bridge VPC NAT (reapplied after docker/netbird)');
    expect(text).toContain('systemctl daemon-reload && systemctl enable --now hydra-bridge-nat.service');
    expect(text).not.toContain('netfilter-persistent save');
  });

  it('drops internal sources arriving on the upstream before allowing them, so a spoofed WAN packet is not trusted', () => {
    const { text } = block(buildContext(VPC), 'firewall-rules');
    const spoof = "ufw deny in on eno1 from 10.2.0.0/16 comment 'VPC - Anti-spoof 10.2.0.0/16 on upstream'";
    expect(text).toContain(spoof);
    expect(text).toContain('ufw deny in on eno1 from 10.3.0.0/16');
    expect(text.indexOf(spoof)).toBeLessThan(text.indexOf("ufw allow from 10.2.0.0/16 comment 'primary network'"));
    expect(block(buildContext(VPC), 'firewall-rules', 'iptables').text).toContain(
      'iptables -A INPUT -i eno1 -s 10.2.0.0/16 -m comment --comment "VPC - Anti-spoof 10.2.0.0/16 on upstream" -j DROP',
    );
  });

  it('does not anti-spoof a zone-controller prefix attached to the upstream itself, since it legitimately arrives there', () => {
    const ctx = buildContext({
      networkType: ZoneNetworkType.VPC,
      interfaces: [
        { name: 'enp1s0', ips: [{ id: 'ip-b', address: '10.2.0.5/16', prefixId: 'p-zctrl' }] },
        {
          name: 'eno1',
          tags: ['oob', 'oob-upstream'],
          ips: [{ id: 'ip-o', address: '10.100.0.1/16', prefixId: 'p-oob' }],
        },
      ],
      prefixes: [
        { id: 'p-zctrl', cidr: '10.2.0.0/16', roleSlug: 'primary' },
        { id: 'p-oob', cidr: '10.100.0.0/16', roleSlug: 'management' },
      ],
    });
    const { text } = block(ctx, 'firewall-rules');
    expect(text).toContain('ufw deny in on eno1 from 10.2.0.0/16');
    expect(text).not.toContain('ufw deny in on eno1 from 10.100.0.0/16');
  });

  it('emits no anti-spoof rules on a non-VPC zone controller', () => {
    expect(block(buildContext(NON_VPC), 'firewall-rules').text).not.toContain('Anti-spoof');
  });

  it('emits the FORWARD accepts when one interface is both the oob and the egress side', () => {
    // a single-interface zone controller NATs hairpin out the same NIC; docker overrides `-P FORWARD ACCEPT`,
    // so the accepts must be emitted regardless
    const ctx = buildContext({
      networkType: ZoneNetworkType.VPC,
      interfaces: [
        {
          name: 'eno1',
          tags: ['oob', 'oob-upstream'],
          ips: [{ id: 'ip-o', address: '10.100.0.2/16', prefixId: 'p-oob' }],
        },
      ],
      prefixes: [{ id: 'p-oob', cidr: '10.100.0.0/16' }],
    });
    const { text } = block(ctx, 'nat-forwarding');
    // same NIC on both sides, so the masquerade proves oob === egress
    expect(text).toContain('-s 10.100.0.0/16 ! -d 10.100.0.0/16 -o eno1 -j MASQUERADE');
    expect(text).toContain('iptables -I FORWARD 1 -s 10.100.0.0/16 -j ACCEPT');
    expect(text).toContain(
      'iptables -I FORWARD 1 -d 10.100.0.0/16 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT',
    );
  });

  it('selects the OOB subnet (not a zone-controller role) when the oob interface carries several addresses', () => {
    // The oob interface holds a primary zone controller IP *before* the OOB IP. First-match-wins would pick
    // the zone controller subnet for NAT/DRBD; the OOB network is the prefix with no role and must win regardless.
    const ctx = buildContext({
      networkType: ZoneNetworkType.VPC,
      interfaces: [
        {
          name: 'eno2',
          tags: ['oob'],
          ips: [
            { id: 'ip-b2', address: '10.2.0.9/16', prefixId: 'p-zctrl' },
            { id: 'ip-o', address: '10.100.0.2/16', prefixId: 'p-oob' },
          ],
        },
        { name: 'eno1', tags: ['oob-upstream'], ips: [{ id: 'ip-u', address: '172.16.0.2/24', prefixId: 'p-up' }] },
      ],
      prefixes: [
        { id: 'p-zctrl', cidr: '10.2.0.0/16', roleSlug: 'primary' },
        { id: 'p-oob', cidr: '10.100.0.0/16' },
        { id: 'p-up', cidr: '172.16.0.0/24' },
      ],
    });
    const { text: rules } = block(ctx, 'firewall-rules');
    expect(rules).toContain(
      "ufw allow from 10.100.0.0/16 to any port 7788 proto tcp comment 'VPC - UFM HA DRBD sync from OOB'",
    );
    const { text: nat } = block(ctx, 'nat-forwarding');
    expect(nat).toContain('-s 10.100.0.0/16 ! -d 10.100.0.0/16 -o eno1 -j MASQUERADE');
    expect(nat).not.toContain('-s 10.2.0.0/16 ! -d 10.2.0.0/16');
  });

  it('suffixes the NAT egress interface with the VLAN tag when the upstream prefix has a vlan', () => {
    const ctx = buildContext({
      networkType: ZoneNetworkType.VPC,
      interfaces: [
        { name: 'eno1', tags: ['oob-upstream'], ips: [{ id: 'ip-u', address: '172.16.0.2/24', prefixId: 'p-up' }] },
        { name: 'eno2', tags: ['oob'], ips: [{ id: 'ip-o', address: '10.100.0.2/16', prefixId: 'p-oob' }] },
      ],
      prefixes: [
        { id: 'p-up', cidr: '172.16.0.0/24', vlanVid: 100 },
        { id: 'p-oob', cidr: '10.100.0.0/16' },
      ],
    });
    const { text } = block(ctx, 'nat-forwarding');
    expect(text).toContain('-o eno1.100 -j MASQUERADE');
  });

  it('renders an empty NAT block with a warning when OOB tags are missing', () => {
    const ctx = buildContext({
      networkType: ZoneNetworkType.VPC,
      interfaces: [{ name: 'enp1s0', ips: [{ id: 'ip-1', address: '10.2.0.5/16', prefixId: 'p-1' }] }],
      prefixes: [{ id: 'p-1', cidr: '10.2.0.0/16', roleSlug: 'primary' }],
    });
    const { block: nat } = block(ctx, 'nat-forwarding');
    expect(nat.rules).toHaveLength(0);
    expect(nat.description).toContain('oob');
  });
});

describe('serializeRule', () => {
  it('renders each rule kind to its CLI form', () => {
    expect(serializeRule({ kind: 'named', action: 'allow', name: 'OpenSSH' })).toBe('ufw allow OpenSSH');
    expect(serializeRule({ kind: 'port', action: 'allow', port: '22', proto: 'tcp' })).toBe('ufw allow 22/tcp');
    expect(serializeRule({ kind: 'from', action: 'deny', src: '10.0.0.0/8', port: '8080', proto: 'tcp' })).toBe(
      'ufw deny from 10.0.0.0/8 to any port 8080 proto tcp',
    );
    expect(serializeRule({ kind: 'interface', action: 'allow', direction: 'in', iface: 'wt0' })).toBe(
      'ufw allow in on wt0',
    );
    expect(serializeRule({ kind: 'route', action: 'allow', inIface: 'wt0', outIface: 'eth0' })).toBe(
      'ufw route allow in on wt0 out on eth0',
    );
    expect(serializeRule({ kind: 'default', direction: 'incoming', policy: 'deny' })).toBe('ufw default deny incoming');
    expect(serializeRule({ kind: 'enable' })).toBe('ufw --force enable');
    expect(
      serializeRule({ kind: 'iptables', table: 'nat', chain: 'POSTROUTING', rule: '-s 10.0.0.0/8 -j MASQUERADE' }),
    ).toBe(
      'iptables -t nat -D POSTROUTING -s 10.0.0.0/8 -j MASQUERADE 2>/dev/null; iptables -t nat -A POSTROUTING -s 10.0.0.0/8 -j MASQUERADE',
    );
  });

  it('persists sysctl toggles, since a zone controller that loses ip_forward on reboot silently stops routing', () => {
    expect(serializeRule({ kind: 'sysctl', key: 'net.ipv4.ip_forward', value: '1' })).toBe(
      "sysctl -w net.ipv4.ip_forward=1\necho 'net.ipv4.ip_forward=1' > /etc/sysctl.d/60-net-ipv4-ip_forward.conf",
    );
  });

  it('strips single quotes from comments to keep the shell command well-formed', () => {
    expect(serializeRule({ kind: 'from', action: 'allow', src: '10.0.0.0/8', comment: "it's fine" })).toBe(
      "ufw allow from 10.0.0.0/8 comment 'its fine'",
    );
  });
});

describe('serializeRule — iptables dialect', () => {
  const ipt = (rule: Parameters<typeof serializeRule>[0]) => serializeRule(rule, 'iptables');

  it('maps ufw actions onto iptables targets', () => {
    expect(ipt({ kind: 'from', action: 'allow', src: '10.0.0.0/8' })).toBe('iptables -A INPUT -s 10.0.0.0/8 -j ACCEPT');
    expect(ipt({ kind: 'from', action: 'deny', src: '10.0.0.0/8' })).toBe('iptables -A INPUT -s 10.0.0.0/8 -j DROP');
    expect(ipt({ kind: 'from', action: 'reject', src: '10.0.0.0/8' })).toBe(
      'iptables -A INPUT -s 10.0.0.0/8 -j REJECT',
    );
  });

  it('routes an IPv6 source to ip6tables and an IPv4 source to iptables', () => {
    // 2001:db8::/32 is the RFC 3849 documentation-reserved IPv6 block — this test is about
    // serializeRule's address-family routing, not any real subnet.
    expect(ipt({ kind: 'from', action: 'allow', src: '2001:db8::/32', comment: 'Hydra DC' })).toBe(
      'ip6tables -A INPUT -s 2001:db8::/32 -m comment --comment "Hydra DC" -j ACCEPT',
    );
    expect(ipt({ kind: 'from', action: 'deny', src: '10.0.0.0/8', port: '8080', proto: 'tcp' })).toBe(
      'iptables -A INPUT -p tcp -s 10.0.0.0/8 --dport 8080 -j DROP',
    );
  });

  it('applies address-family-agnostic rules to both stacks, as ufw does', () => {
    expect(ipt({ kind: 'port', action: 'allow', port: '22', proto: 'tcp', comment: 'SSH access' })).toBe(
      [
        'iptables -A INPUT -p tcp --dport 22 -m comment --comment "SSH access" -j ACCEPT',
        'ip6tables -A INPUT -p tcp --dport 22 -m comment --comment "SSH access" -j ACCEPT',
      ].join('\n'),
    );
    expect(ipt({ kind: 'interface', action: 'allow', direction: 'in', iface: 'wt0' })).toBe(
      ['iptables -A INPUT -i wt0 -j ACCEPT', 'ip6tables -A INPUT -i wt0 -j ACCEPT'].join('\n'),
    );
    expect(ipt({ kind: 'route', action: 'allow', inIface: 'wt0', outIface: 'eth0' })).toBe(
      ['iptables -A FORWARD -i wt0 -o eth0 -j ACCEPT', 'ip6tables -A FORWARD -i wt0 -o eth0 -j ACCEPT'].join('\n'),
    );
    expect(ipt({ kind: 'default', direction: 'incoming', policy: 'deny' })).toBe(
      ['iptables -P INPUT DROP', 'ip6tables -P INPUT DROP'].join('\n'),
    );
  });

  it('opens both protocols when the rule carries a port but no proto, as ufw does', () => {
    expect(ipt({ kind: 'port', action: 'allow', port: '53' })).toBe(
      [
        'iptables -A INPUT -p tcp --dport 53 -j ACCEPT',
        'ip6tables -A INPUT -p tcp --dport 53 -j ACCEPT',
        'iptables -A INPUT -p udp --dport 53 -j ACCEPT',
        'ip6tables -A INPUT -p udp --dport 53 -j ACCEPT',
      ].join('\n'),
    );
  });

  it('re-creates the baseline ufw applies implicitly, so the later DROP policy cannot strand the operator', () => {
    const reset = ipt({ kind: 'reset' });
    expect(reset).toContain('iptables -A INPUT -i lo -j ACCEPT');
    expect(reset).toContain('iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT');
    expect(reset).toContain('ip6tables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT');
    // NDP/PMTUD die without ICMPv6.
    expect(reset).toContain('ip6tables -A INPUT -p ipv6-icmp -j ACCEPT');
    // Policies go permissive before the flush so the flush itself cannot lock anyone out.
    expect(reset.indexOf('iptables -P INPUT ACCEPT')).toBeLessThan(reset.indexOf('iptables -F'));
    // Established-accept must precede the invalid-drop, mirroring ufw's before.rules.
    expect(reset.indexOf('iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT')).toBeLessThan(
      reset.indexOf('iptables -A INPUT -m conntrack --ctstate INVALID -j DROP'),
    );
  });

  it('persists on enable, since raw iptables would otherwise lose the ruleset on reboot', () => {
    expect(ipt({ kind: 'enable' })).toBe(
      ['apt-get install -y iptables-persistent', 'netfilter-persistent save'].join('\n'),
    );
  });

  it('logs what the policy drops by appending a rate-limited LOG at the tail of INPUT', () => {
    expect(ipt({ kind: 'logging' })).toContain(
      'iptables -A INPUT -m limit --limit 3/min --limit-burst 10 -j LOG --log-prefix "[IPTABLES BLOCK] "',
    );
  });

  it('passes through the dialect-independent kinds unchanged', () => {
    expect(ipt({ kind: 'sysctl', key: 'net.ipv4.ip_forward', value: '1' })).toBe(
      serializeRule({ kind: 'sysctl', key: 'net.ipv4.ip_forward', value: '1' }),
    );
    expect(ipt({ kind: 'shell', command: 'netfilter-persistent save' })).toBe('netfilter-persistent save');
    expect(ipt({ kind: 'iptables', table: 'nat', chain: 'POSTROUTING', rule: '-s 10.0.0.0/8 -j MASQUERADE' })).toBe(
      serializeRule({ kind: 'iptables', table: 'nat', chain: 'POSTROUTING', rule: '-s 10.0.0.0/8 -j MASQUERADE' }),
    );
  });

  it('strips double quotes from comments to keep the shell command well-formed', () => {
    expect(ipt({ kind: 'from', action: 'allow', src: '10.0.0.0/8', comment: 'say "hi"' })).toBe(
      'iptables -A INPUT -s 10.0.0.0/8 -m comment --comment "say hi" -j ACCEPT',
    );
  });
});

describe('planFirewallRuleset — iptables dialect end to end', () => {
  it('renders the same plan as iptables commands, preserving deny-before-allow order', () => {
    const { text } = block(buildContext(NON_VPC), 'firewall-rules', 'iptables');
    const denyIdx = text.indexOf('iptables -A INPUT -p tcp -s 10.0.0.0/24 --dport 8080');
    const allowIdx = text.indexOf('iptables -A INPUT -s 10.0.0.0/24 -m comment --comment "primary network"');
    expect(denyIdx).toBeGreaterThanOrEqual(0);
    expect(allowIdx).toBeGreaterThan(denyIdx);
    expect(text).not.toMatch(/^ufw /m);
  });

  it('sets the drop policy only after the allow rules are in place', () => {
    const ctx = buildContext(NON_VPC);
    const { text: rules } = block(ctx, 'firewall-rules', 'iptables');
    const { text: defaults } = block(ctx, 'firewall-defaults', 'iptables');
    expect(rules).toContain('-j ACCEPT');
    expect(rules).not.toContain('-P INPUT DROP');
    expect(defaults).toContain('iptables -P INPUT DROP');
    expect(defaults).toContain('ip6tables -P INPUT DROP');
  });

  it('keeps the VPC NAT block byte-identical across dialects — it is raw iptables either way', () => {
    const ctx = buildContext(VPC);
    expect(block(ctx, 'nat-forwarding', 'iptables').text).toBe(block(ctx, 'nat-forwarding').text);
  });
});
