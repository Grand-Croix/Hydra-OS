import {
  type DeviceBootTrail,
  EMPTY_BOOT_HANDOFF,
  type PrefixDhcpConfig,
  type ZoneControllerDhcpHealth,
} from '@repo/api-client';
import { BOOT_CODES, BOOT_STEP_BUDGET_MS } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import {
  BOOT_GRACE_MS,
  deviceBootReadiness,
  HUB_BOOT_CHECKS,
  prefixBootFindings,
  type ZoneBootPrefixInput,
  zoneBootReadiness,
  type ZoneBootReadinessInput,
  zonePrefixFindings,
} from '../boot-readiness';
import type { BootIdentity } from '../prefix-boot-queries';

const DEVICE = '22222222-2222-2222-2222-222222222222';
const ZONE = '11111111-1111-1111-1111-111111111111';
const PREFIX = '33333333-3333-3333-3333-333333333333';
const PXE_MAC = 'aa:bb:cc:dd:ee:ff';
const BMC_ADDRESS = '10.0.2.10';

const READY_CONFIG: PrefixDhcpConfig = {
  dhcpMode: 'PROXY',
  dhcpLeaseTtlSeconds: null,
  ipxeBuildTarget: 'IPXE',
  dhcpOptions: [],
  dhcpProxyAllowedMacs: [PXE_MAC],
  dhcpProxyPeerAuthoritative: true,
  dhcpRelayAgentIp: null,
  gatewayIp: null,
};

const SAME_DEVICE: BootIdentity = { pxeDeviceId: 'device-1', bmcDeviceId: 'device-1' };
const QUERY = { mac: PXE_MAC, bmcAddress: BMC_ADDRESS };

const codes = (
  config: PrefixDhcpConfig,
  identity: BootIdentity | null = SAME_DEVICE,
  allowlist: readonly string[] = [PXE_MAC],
): string[] => prefixBootFindings(config, identity, QUERY, allowlist).map((finding) => finding.code);

describe('prefixBootFindings', () => {
  it('reports PXE-102 when the prefix builds no DHCP subnet', () => {
    expect(codes({ ...READY_CONFIG, dhcpMode: null })).toEqual(['PXE-102']);
  });

  it('reports PXE-102 when the DHCP mode is explicitly OFF', () => {
    expect(codes({ ...READY_CONFIG, dhcpMode: 'OFF' })).toEqual(['PXE-102']);
  });

  it('reports PXE-103 when the prefix offers no iPXE build target', () => {
    expect(codes({ ...READY_CONFIG, ipxeBuildTarget: null })).toEqual(['PXE-103']);
  });

  it('passes PXE-104 when only a reservation admits the mac', () => {
    expect(
      prefixBootFindings({ ...READY_CONFIG, dhcpProxyAllowedMacs: [] }, SAME_DEVICE, QUERY, [PXE_MAC]).map(
        (f) => f.code,
      ),
    ).toEqual([]);
  });

  it('compares the mac in canonical form', () => {
    const upper = { mac: PXE_MAC.toUpperCase(), bmcAddress: BMC_ADDRESS };
    expect(prefixBootFindings(READY_CONFIG, SAME_DEVICE, upper, [PXE_MAC]).map((f) => f.code)).toEqual([]);
  });

  it('reports PXE-104 when the effective allowlist excludes the mac', () => {
    expect(prefixBootFindings(READY_CONFIG, SAME_DEVICE, QUERY, ['80:61:5f:15:4a:29']).map((f) => f.code)).toEqual([
      'PXE-104',
    ]);
  });

  it('reports PXE-106 when the MAC and the BMC address resolve to different devices', () => {
    expect(codes(READY_CONFIG, { pxeDeviceId: 'device-1', bmcDeviceId: 'device-2' })).toEqual(['PXE-106']);
  });

  it('names an unregistered PXE MAC instead of blaming two devices', () => {
    const [finding] = prefixBootFindings(READY_CONFIG, { pxeDeviceId: null, bmcDeviceId: 'device-1' }, QUERY, [
      PXE_MAC,
    ]);
    expect(finding.code).toBe('PXE-106');
    expect(finding.message).toContain(`No hub device carries the PXE MAC ${PXE_MAC}`);
    expect(finding.message).not.toContain('different hub devices');
  });

  it('names an unregistered BMC address instead of blaming two devices', () => {
    const [finding] = prefixBootFindings(READY_CONFIG, { pxeDeviceId: 'device-1', bmcDeviceId: null }, QUERY, [
      PXE_MAC,
    ]);
    expect(finding.message).toContain(`No hub device carries the BMC address ${BMC_ADDRESS}`);
    expect(finding.message).not.toContain('different hub devices');
  });

  it('does not report PXE-106 when neither address resolves to a device', () => {
    expect(codes(READY_CONFIG, { pxeDeviceId: null, bmcDeviceId: null })).toEqual([]);
  });

  it('skips the identity check when no identity was resolved', () => {
    expect(codes(READY_CONFIG, null)).toEqual([]);
  });

  it('carries the registry severity on every finding', () => {
    const findings = prefixBootFindings(
      { ...READY_CONFIG, dhcpMode: null, ipxeBuildTarget: null },
      { pxeDeviceId: 'device-1', bmcDeviceId: 'device-2' },
      QUERY,
      [PXE_MAC],
    );
    expect(findings.length).toBeGreaterThan(0);
    for (const finding of findings) expect(finding.severity).toBe(BOOT_CODES[finding.code].severity);
  });

  it('orders findings by code, as the response schema promises', () => {
    const observed = codes(
      { ...READY_CONFIG, dhcpMode: null, ipxeBuildTarget: null },
      { pxeDeviceId: 'device-1', bmcDeviceId: 'device-2' },
    );
    expect(observed.length).toBeGreaterThan(1);
    expect(observed).toEqual([...observed].sort());
  });

  it('reports nothing for a fully configured prefix', () => {
    expect(codes(READY_CONFIG)).toEqual([]);
  });

  it('runs every check the table declares', () => {
    const split = { pxeDeviceId: 'device-1', bmcDeviceId: 'device-2' };
    const withoutDhcp = codes({ ...READY_CONFIG, dhcpMode: null, ipxeBuildTarget: null }, split);
    const withProxyRefusal = codes(READY_CONFIG, split, []);
    const observed = [...new Set([...withoutDhcp, ...withProxyRefusal])].sort();
    expect(observed).toEqual(Object.keys(HUB_BOOT_CHECKS).sort());
  });
});

const trail = (over: Partial<DeviceBootTrail> = {}): DeviceBootTrail => ({
  deviceId: DEVICE,
  pxeMac: PXE_MAC,
  pxeInterface: 'eth0',
  pxeMacSource: 'address',
  candidateMacs: [],
  zoneId: ZONE,
  trail: {
    pxe: { outcome: 'offered', atMs: 1789560131000 },
    chainReached: true,
    chainAtMs: null,
    chainDeviceMismatch: false,
    readError: null,
    handoff: EMPTY_BOOT_HANDOFF,
  },
  bootExpected: { expected: false, since: null, reason: 'none' },
  readAt: '2026-09-16T12:00:00.000Z',
  ...over,
});

const evaluate = (over: Partial<Parameters<typeof deviceBootReadiness>[0]> = {}) =>
  deviceBootReadiness({
    deviceId: DEVICE,
    subject: 'gpu-node-07',
    bmcAddress: null,
    trail: trail(),
    selected: { id: PREFIX, selection: 'containing' },
    prefixFindings: [],
    ...over,
  });

describe('deviceBootReadiness', () => {
  it('waits for the dhcp offer budget before it calls silence a finding', () => {
    expect(BOOT_GRACE_MS).toBe(BOOT_STEP_BUDGET_MS.wait_for_dhcp_offer);
  });

  it('merges hub prefix findings with the prefix id and tags the source', () => {
    const out = evaluate({ prefixFindings: [{ code: 'PXE-104', severity: 'error', message: 'excluded' }] });
    expect(out.findings).toEqual([
      { code: 'PXE-104', severity: 'error', message: 'excluded', source: 'hub-prefix', prefixId: PREFIX },
    ]);
    expect(out.prefixId).toBe(PREFIX);
    expect(out.prefixSelection).toBe('containing');
    expect(out.evaluated).toEqual({ hubPrefix: true, bootTrail: true, bootedWithoutDhcp: false, gateway: false });
  });

  it('carries the chosen interface and why it was chosen through from the trail', () => {
    const out = evaluate({ trail: trail({ pxeInterface: 'ens4047f0np0', pxeMacSource: 'marker' }) });
    expect(out).toMatchObject({ pxeMac: PXE_MAC, pxeInterface: 'ens4047f0np0', pxeMacSource: 'marker' });
  });

  it('reports PXE-107 and hubPrefix false when no prefix is selected', () => {
    const out = evaluate({ selected: null, prefixFindings: null });
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
    expect(out.evaluated.hubPrefix).toBe(false);
    expect(out.prefixId).toBeNull();
    expect(out.prefixSelection).toBe('none');
  });

  it('adds the trail finding when a boot is expected and the trail is silent', () => {
    const out = evaluate({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: false,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: null,
          handoff: EMPTY_BOOT_HANDOFF,
        },
        bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      }),
    });
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-111', 'boot-trail']]);
  });

  it('reports one PXE-107 from the trail when the device has no data MAC', () => {
    const out = evaluate({
      selected: null,
      prefixFindings: null,
      trail: trail({
        pxeMac: null,
        zoneId: null,
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'no data interface with a MAC',
          handoff: EMPTY_BOOT_HANDOFF,
        },
      }),
    });
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-107', 'boot-trail']]);
    expect(out.evaluated).toEqual({ hubPrefix: false, bootTrail: false, bootedWithoutDhcp: false, gateway: false });
  });

  it('reports one PXE-107 from the trail when the zone could not be resolved', () => {
    const out = evaluate({
      selected: null,
      prefixFindings: null,
      trail: trail({
        zoneId: null,
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'device is not assigned to a zone',
          handoff: EMPTY_BOOT_HANDOFF,
        },
      }),
    });
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-107', 'boot-trail']]);
    expect(out.evaluated).toEqual({ hubPrefix: false, bootTrail: false, bootedWithoutDhcp: false, gateway: false });
  });

  it('flags a boot that reached the chain without a zone controller decision and raises no trail finding', () => {
    const out = evaluate({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: true,
          chainAtMs: Date.parse('2026-09-16T11:05:00.000Z'),
          chainDeviceMismatch: false,
          readError: null,
          handoff: EMPTY_BOOT_HANDOFF,
        },
        bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      }),
    });
    expect(out.evaluated.bootedWithoutDhcp).toBe(true);
    expect(out.findings).toEqual([]);
  });

  it('keeps a chain proven only by the pending marker as silence', () => {
    const out = evaluate({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: true,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: null,
          handoff: EMPTY_BOOT_HANDOFF,
        },
        bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      }),
    });
    expect(out.evaluated.bootedWithoutDhcp).toBe(false);
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-111']);
  });

  it('marks the trail unevaluated when redis was unreadable', () => {
    const out = evaluate({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'ECONNREFUSED',
          handoff: EMPTY_BOOT_HANDOFF,
        },
      }),
    });
    expect(out.evaluated.bootTrail).toBe(false);
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
  });

  it('reports PXE-107, not PXE-111, when the pxe hash did not parse during an expected boot', () => {
    const out = evaluate({
      trail: trail({
        trail: {
          pxe: null,
          chainReached: null,
          chainAtMs: null,
          chainDeviceMismatch: false,
          readError: 'pxe decision hash did not parse: at: Invalid',
          handoff: EMPTY_BOOT_HANDOFF,
        },
        bootExpected: { expected: true, since: '2026-09-16T11:00:00.000Z', reason: 'active-job' },
      }),
    });
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
    expect(out.evaluated.bootTrail).toBe(false);
  });

  it('sorts merged findings by code and carries the bmc address through', () => {
    const out = evaluate({
      bmcAddress: BMC_ADDRESS,
      prefixFindings: [
        { code: 'PXE-106', severity: 'error', message: 'split' },
        { code: 'PXE-102', severity: 'error', message: 'no dhcp' },
      ],
    });
    expect(out.bmcAddress).toBe(BMC_ADDRESS);
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-102', 'PXE-106']);
  });
});

describe('deviceBootReadiness gateway dry-run', () => {
  const fallback = {
    wouldFallBackToDhcp: true,
    misattributedInterfaces: [],
    addressesReachNoNic: false,
    prefixDhcpMode: null,
    zoneServesDhcp: false,
  } as const;

  it('raises PXE-117 on the prefix when the netplan falls back to DHCP on a prefix with no mode', () => {
    const out = evaluate({ gateway: fallback });
    expect(out.findings).toEqual([
      expect.objectContaining({
        code: 'PXE-117',
        severity: BOOT_CODES['PXE-117'].severity,
        source: 'hub-prefix',
        prefixId: PREFIX,
      }),
    ]);
    expect(out.findings[0]?.message).toContain('gpu-node-07');
    expect(out.evaluated.gateway).toBe(true);
  });

  it('treats an OFF mode and a zone that answers no DHCP as no DHCP service', () => {
    expect(evaluate({ gateway: { ...fallback, prefixDhcpMode: 'OFF' } }).findings.map((f) => f.code)).toEqual([
      'PXE-117',
    ]);
    expect(
      evaluate({ gateway: { ...fallback, prefixDhcpMode: 'AUTHORITATIVE', zoneServesDhcp: false } }).findings.map(
        (f) => f.code,
      ),
    ).toEqual(['PXE-117']);
  });

  it('raises nothing when the fallback lands on a prefix the zone serves, or when the health is unknown', () => {
    expect(evaluate({ gateway: { ...fallback, prefixDhcpMode: 'PROXY', zoneServesDhcp: true } }).findings).toEqual([]);
    expect(evaluate({ gateway: { ...fallback, prefixDhcpMode: 'PROXY', zoneServesDhcp: null } }).findings).toEqual([]);
  });

  it('raises nothing when the netplan has a static default route', () => {
    const out = evaluate({ gateway: { ...fallback, wouldFallBackToDhcp: false } });
    expect(out.findings).toEqual([]);
    expect(out.evaluated.gateway).toBe(true);
  });

  it('raises ONB-01 on the device alone, not PXE-117, when the fallback comes from addresses on rows without a MAC', () => {
    const out = evaluate({ gateway: { ...fallback, misattributedInterfaces: ['enp0s2'], addressesReachNoNic: true } });
    expect(out.findings).toEqual([
      expect.objectContaining({
        code: 'ONB-01',
        severity: BOOT_CODES['ONB-01'].severity,
        source: 'hub-prefix',
        prefixId: null,
      }),
    ]);
    expect(out.findings[0]?.message).toContain('enp0s2');
    expect(out.findings[0]?.message).toContain('gpu-node-07');
    expect(out.evaluated.gateway).toBe(true);
  });

  it('raises ONB-01 even when the prefix serves DHCP, since the address rows are wrong either way', () => {
    const out = evaluate({
      gateway: {
        ...fallback,
        misattributedInterfaces: ['enp0s2', 'enp0s3'],
        addressesReachNoNic: true,
        prefixDhcpMode: 'PROXY',
        zoneServesDhcp: true,
      },
    });
    expect(out.findings.map((f) => f.code)).toEqual(['ONB-01']);
    expect(out.findings[0]?.message).toContain('enp0s2, enp0s3');
  });

  it('raises ONB-01 beside PXE-117 when a dropped address sits next to a NIC the fallback blames on the gateway', () => {
    const out = evaluate({ gateway: { ...fallback, misattributedInterfaces: ['enp0s2'] } });
    expect(out.findings.map((f) => f.code)).toEqual(['ONB-01', 'PXE-117']);
  });

  it('raises ONB-01 alone when a dropped address sits next to a NIC that renders statically', () => {
    const out = evaluate({ gateway: { ...fallback, wouldFallBackToDhcp: false, misattributedInterfaces: ['enp0s2'] } });
    expect(out.findings.map((f) => f.code)).toEqual(['ONB-01']);
  });

  it('reports the dry-run as not evaluated, never as passed, when it did not run', () => {
    expect(evaluate({}).evaluated.gateway).toBe(false);
    expect(evaluate({ gateway: null }).evaluated.gateway).toBe(false);
    expect(evaluate({ gateway: fallback, selected: null, prefixFindings: null }).findings.map((f) => f.code)).toEqual([
      'PXE-107',
    ]);
  });
});

describe('zonePrefixFindings', () => {
  it('runs only the prefix-scope checks', () => {
    expect(zonePrefixFindings({ dhcpMode: null, ipxeBuildTarget: null }).map((f) => f.code)).toEqual([
      'PXE-102',
      'PXE-103',
    ]);
    expect(zonePrefixFindings({ dhcpMode: 'PROXY', ipxeBuildTarget: 'IPXE' })).toEqual([]);
    expect(
      Object.values(HUB_BOOT_CHECKS)
        .map((check) => check.scope)
        .sort(),
    ).toEqual(['machine', 'machine', 'prefix', 'prefix']);
  });
});

describe('zoneBootReadiness', () => {
  const CHECKED_AT = '2026-09-16T12:00:00.000Z';
  const answering = { isLeader: true, hydrated: true, answering: true, pxePortBound: true };
  const standby = { isLeader: false, hydrated: true, answering: false, pxePortBound: false };
  const zctrl = (over: Partial<ZoneControllerDhcpHealth> = {}): ZoneControllerDhcpHealth => ({
    instanceId: 'zctrl-a',
    online: true,
    isLeader: true,
    dhcp: answering,
    ...over,
  });
  const gateway = { address: '10.0.1.1', routingPriority: null };
  const primary = (over: Partial<ZoneBootPrefixInput> = {}): ZoneBootPrefixInput => ({
    id: PREFIX,
    cidr: '10.0.1.0/24',
    role: 'PRIMARY',
    config: { ...READY_CONFIG, dhcpMode: 'AUTHORITATIVE' },
    gateway,
    ...over,
  });
  const evaluateZone = (over: Partial<ZoneBootReadinessInput> = {}) =>
    zoneBootReadiness({ zoneId: ZONE, zctrls: [zctrl()], prefixes: [primary()], checkedAt: CHECKED_AT, ...over });

  it('reads the presence list from the deprecated key, so an old caller keeps working', () => {
    const out = zoneBootReadiness({
      zoneId: ZONE,
      bridges: [zctrl()],
      prefixes: [primary()],
      checkedAt: CHECKED_AT,
    });
    expect(out.findings).toEqual([]);
    expect(out.zoneServesDhcp).toBe(true);
    expect(out.bridges).toHaveLength(1);
  });

  it('is ready when a zone controller answers DHCP and the PRIMARY prefix has a gateway and a mode', () => {
    const out = evaluateZone();
    expect(out.findings).toEqual([]);
    expect(out).toMatchObject({
      ready: true,
      zoneServesDhcp: true,
      evaluated: { bridgeHealth: true, gateway: true, checkedAt: CHECKED_AT },
    });
    expect(out.prefixes).toEqual([
      { prefixId: PREFIX, cidr: '10.0.1.0/24', role: 'PRIMARY', dhcpMode: 'AUTHORITATIVE', gatewayAddress: '10.0.1.1' },
    ]);
  });

  it('raises PXE-117 on a gateway-less PRIMARY prefix that serves no DHCP', () => {
    const out = evaluateZone({ prefixes: [primary({ gateway: null, config: { ...READY_CONFIG, dhcpMode: null } })] });
    expect(out.findings.map((f) => [f.code, f.prefixId])).toEqual([
      ['PXE-102', PREFIX],
      ['PXE-117', PREFIX],
    ]);
    expect(out.findings[1]?.message).toContain('10.0.1.0/24');
    expect(out.ready).toBe(false);
  });

  it('raises PXE-117 on a gateway-less PRIMARY prefix when no online zone controller answers DHCP', () => {
    const out = evaluateZone({
      zctrls: [zctrl({ dhcp: standby, isLeader: false })],
      prefixes: [primary({ gateway: null })],
    });
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([
      ['PXE-105', 'bridge-health'],
      ['PXE-117', 'hub-prefix'],
    ]);
    expect(out.zoneServesDhcp).toBe(false);
  });

  it('raises PXE-117 when the reader found no live gateway row, even while the zone serves DHCP on the prefix', () => {
    const out = evaluateZone({ prefixes: [primary({ gateway: null })] });
    expect(out.findings).toEqual([
      {
        code: 'PXE-117',
        severity: 'error',
        message: 'Prefix 10.0.1.0/24 has no live gateway; every commissioned device on it will fall back to DHCP',
        source: 'hub-prefix',
        prefixId: PREFIX,
      },
    ]);
    expect(out.prefixes[0]?.gatewayAddress).toBeNull();
    expect(out.zoneServesDhcp).toBe(true);
    expect(out.ready).toBe(false);
  });

  it('raises no gateway finding for a PRIMARY prefix whose gateway row resolves to a live address', () => {
    const out = evaluateZone({ prefixes: [primary({ gateway: { address: '10.0.1.254', routingPriority: 10 } })] });
    expect(out.findings).toEqual([]);
    expect(out.prefixes[0]?.gatewayAddress).toBe('10.0.1.254');
  });

  it('reports health unknown with PXE-107, never PXE-105, when the presence predates the standby field', () => {
    const out = evaluateZone({ zctrls: [zctrl({ dhcp: null })] });
    expect(out.findings.map((f) => [f.code, f.source])).toEqual([['PXE-107', 'bridge-health']]);
    expect(out.zoneServesDhcp).toBeNull();
    expect(out.ready).toBe(true);
  });

  it('lets one answering zone controller outvote a zone controller with no health report', () => {
    const out = evaluateZone({ zctrls: [zctrl({ instanceId: 'old', dhcp: null, isLeader: false }), zctrl()] });
    expect(out.findings).toEqual([]);
    expect(out.zoneServesDhcp).toBe(true);
  });

  it('raises PXE-105 when no zone controller is online', () => {
    const out = evaluateZone({ zctrls: [zctrl({ online: false })] });
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-105']);
    expect(out.zoneServesDhcp).toBe(false);
    expect(out.ready).toBe(false);
  });

  it('reports the zone controller health as not evaluated when the presence could not be read', () => {
    const out = evaluateZone({ zctrls: null });
    expect(out.findings.map((f) => f.code)).toEqual(['PXE-107']);
    expect(out.bridges).toEqual([]);
    expect(out.evaluated.bridgeHealth).toBe(false);
    expect(out.ready).toBe(false);
  });

  it('never reads as ready when the gateway check had no PRIMARY prefix to run on', () => {
    const out = evaluateZone({
      prefixes: [primary({ id: 'p-2', role: null, cidr: '10.0.2.0/24', gateway: null })],
    });
    expect(out.findings.map((f) => f.severity)).toEqual(['warn']);
    expect(out.findings[0]?.code).toBe('PXE-107');
    expect(out.evaluated.gateway).toBe(false);
    expect(out.ready).toBe(false);
  });

  it('runs the prefix-scope checks on every serving prefix and sorts the findings by code', () => {
    const out = evaluateZone({
      prefixes: [
        primary({ config: { ...READY_CONFIG, dhcpMode: 'AUTHORITATIVE', ipxeBuildTarget: null } }),
        primary({ id: 'p-2', role: null, cidr: '10.0.2.0/24', config: { ...READY_CONFIG, dhcpMode: 'PROXY' } }),
      ],
    });
    expect(out.findings.map((f) => [f.code, f.prefixId])).toEqual([['PXE-103', PREFIX]]);
    expect(out.prefixes.map((p) => p.prefixId)).toEqual([PREFIX, 'p-2']);
  });
});
