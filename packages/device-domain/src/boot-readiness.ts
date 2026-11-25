import type {
  BootReadinessFinding,
  DeviceBootReadiness,
  DeviceBootTrail,
  DhcpMode,
  IpxeBuildTarget,
  PrefixBootReadinessFinding,
  PrefixBootReadinessQuery,
  PrefixDhcpConfig,
  ZoneBootReadiness,
  ZoneControllerDhcpHealth,
} from '@repo/api-client';
import type { IpamRole } from '@repo/database';
import {
  BOOT_CODE,
  BOOT_CODES,
  BOOT_STEP_BUDGET_MS,
  type BootCode,
  bootCodeSpec,
  canonicalMac,
  TRAIL_BOOT_CODES,
  trailFindings,
} from '@repo/utils';
import type { BootIdentity, BootPrefixSelection, PrefixGateway } from './prefix-boot-queries';

// silence counts as a finding only after the zone controller itself would have given up waiting for the offer
export const BOOT_GRACE_MS = BOOT_STEP_BUDGET_MS.wait_for_dhcp_offer;

interface BootCheckSubject {
  dhcpMode: DhcpMode | null;
  ipxeBuildTarget: IpxeBuildTarget | null;
  // the effective allowlist the zone controller enforces (operator entries plus reservations), not the operator column alone
  dhcpProxyAllowedMacs: readonly string[];
  mac: string;
  // present exactly when identity is, since resolving an identity is what needs the address
  bmcAddress?: string;
  identity: BootIdentity | null;
}

type PrefixCheckSubject = Pick<BootCheckSubject, 'dhcpMode' | 'ipxeBuildTarget'>;

// a prefix-scope check reads the prefix alone, so the zone preflight can run it with no machine in hand
interface PrefixBootCheck {
  scope: 'prefix';
  fails: (prefix: PrefixCheckSubject) => boolean;
  message: (prefix: PrefixCheckSubject) => string;
}

interface MachineBootCheck {
  scope: 'machine';
  fails: (subject: BootCheckSubject) => boolean;
  message: (subject: BootCheckSubject) => string;
}

type BootCheck = PrefixBootCheck | MachineBootCheck;

// Keyed by registry code and typed against it, so a code the zone controller does not register is a compile
// error; the severity is read from the @repo/utils registry, never restated here.
type HubBootCode = Extract<
  BootCode,
  | typeof BOOT_CODE.noDhcpSubnet
  | typeof BOOT_CODE.noBootFile
  | typeof BOOT_CODE.allowlistExcludes
  | typeof BOOT_CODE.identityMismatch
>;

export const HUB_BOOT_CHECKS = {
  [BOOT_CODE.noDhcpSubnet]: {
    scope: 'prefix',
    // OFF joins an unset mode: both build no subnet, so both leave the machine with no offer.
    fails: (prefix: PrefixCheckSubject) => prefix.dhcpMode === null || prefix.dhcpMode === 'OFF',
    message: () => 'This prefix serves no DHCP. Set a DHCP mode on the prefix DHCP settings in the hub.',
  },
  [BOOT_CODE.noBootFile]: {
    scope: 'prefix',
    // The column is NOT NULL with a default, so only an out-of-band write leaves a prefix with no target.
    fails: (prefix: PrefixCheckSubject) => prefix.ipxeBuildTarget === null,
    message: () =>
      'This prefix offers no boot file. Select an iPXE build target on the prefix DHCP settings in the hub.',
  },
  [BOOT_CODE.allowlistExcludes]: {
    scope: 'machine',
    // The allowlist is read only in PROXY mode; any other mode would name a field the zone controller never consults.
    fails: (subject: BootCheckSubject) =>
      subject.dhcpMode === 'PROXY' && !subject.dhcpProxyAllowedMacs.includes(subject.mac),
    message: (subject: BootCheckSubject) =>
      `The proxy allowlist on this prefix, operator entries plus reserved addresses, does not contain ${subject.mac}. Add the MAC to the prefix DHCP settings in the hub.`,
  },
  [BOOT_CODE.identityMismatch]: {
    scope: 'machine',
    // Two unknowns are not a split identity — no hub device claims either, a different problem entirely.
    fails: (subject: BootCheckSubject) =>
      subject.identity !== null && subject.identity.pxeDeviceId !== subject.identity.bmcDeviceId,
    // one address resolving alone is an unregistered address, not two devices disagreeing, and the
    // remedy is to register it rather than to reconcile interfaces
    message: (subject: BootCheckSubject) => {
      const identity = subject.identity;
      if (identity !== null && identity.pxeDeviceId === null) {
        return `No hub device carries the PXE MAC ${subject.mac}, while the BMC address resolves to one. Add the PXE MAC as an interface on that device.`;
      }
      if (identity !== null && identity.bmcDeviceId === null) {
        return `No hub device carries the BMC address ${subject.bmcAddress}, while the PXE MAC ${subject.mac} resolves to one. Add the BMC address as an interface on that device.`;
      }
      return `The PXE MAC ${subject.mac} and the BMC address ${subject.bmcAddress} name different hub devices. Correct the device interfaces so one device owns both.`;
    },
  },
} satisfies Record<HubBootCode, BootCheck>;

function isHubBootCode(code: string): code is HubBootCode {
  return code in HUB_BOOT_CHECKS;
}

const HUB_BOOT_CODES: readonly HubBootCode[] = Object.keys(HUB_BOOT_CHECKS).filter(isHubBootCode);

function hubFinding(code: HubBootCode, message: string): PrefixBootReadinessFinding {
  return { code, severity: BOOT_CODES[code].severity, message };
}

export function prefixBootFindings(
  config: PrefixDhcpConfig,
  identity: BootIdentity | null,
  query: PrefixBootReadinessQuery,
  proxyAllowlist: readonly string[],
): PrefixBootReadinessFinding[] {
  const subject: BootCheckSubject = {
    ...config,
    dhcpProxyAllowedMacs: proxyAllowlist,
    mac: canonicalMac(query.mac) ?? query.mac,
    bmcAddress: query.bmcAddress,
    identity,
  };
  // the response schema promises findings ordered by code, so sort rather than trust the list order
  return HUB_BOOT_CODES.filter((code) => HUB_BOOT_CHECKS[code].fails(subject))
    .sort()
    .map((code) => hubFinding(code, HUB_BOOT_CHECKS[code].message(subject)));
}

/** The prefix-scope checks alone, for a zone read that has no machine to check against. */
export function zonePrefixFindings(config: PrefixCheckSubject): PrefixBootReadinessFinding[] {
  return HUB_BOOT_CODES.flatMap((code) => {
    const check: BootCheck = HUB_BOOT_CHECKS[code];
    return check.scope === 'prefix' && check.fails(config) ? [hubFinding(code, check.message(config))] : [];
  }).sort((a, b) => a.code.localeCompare(b.code));
}

/** What the hub learns from rendering the netplan the zone controller would: its default route and whether its addresses reach a NIC. */
export interface GatewayDryRun {
  // the planner placed no address on any NIC, so the rendered netplan is the wildcard DHCP fallback
  wouldFallBackToDhcp: boolean;
  // interfaces whose addresses the rendered ethernets block leaves out for want of a MAC
  misattributedInterfaces: readonly string[];
  // every addressed interface lacks a MAC, so the fallback above comes from the rows, not the gateway
  addressesReachNoNic: boolean;
  prefixDhcpMode: DhcpMode | null;
  // null when the zone controller health could not be read or the zone controllers predate the DHCP health report
  zoneServesDhcp: boolean | null;
}

// NULL and OFF both build no subnet; a zone whose online zone controllers answer nothing serves none either way
export function hasNoDhcpService(dhcpMode: DhcpMode | null, zoneServesDhcp: boolean | null): boolean {
  return dhcpMode === null || dhcpMode === 'OFF' || zoneServesDhcp === false;
}

// dry-run findings read the rendered netplan, not the prefix or machine subject HUB_BOOT_CHECKS evaluates

function fallbackFinding(message: string, prefixId: string): BootReadinessFinding {
  return {
    code: BOOT_CODE.liveOsNoNetwork,
    severity: bootCodeSpec(BOOT_CODE.liveOsNoNetwork).severity,
    message,
    source: 'hub-prefix',
    prefixId,
  };
}

export interface DeviceBootReadinessInput {
  deviceId: string;
  subject: string;
  bmcAddress: string | null;
  trail: DeviceBootTrail;
  selected: BootPrefixSelection | null;
  // null when the prefix checks did not run: no prefix was selected or the device has no data MAC
  prefixFindings: PrefixBootReadinessFinding[] | null;
  // absent or null when the netplan dry-run did not run, which the response reports rather than passes
  gateway?: GatewayDryRun | null;
}

const byCode = (a: BootReadinessFinding, b: BootReadinessFinding): number => a.code.localeCompare(b.code);

export function deviceBootReadiness({
  deviceId,
  subject,
  bmcAddress,
  trail,
  selected,
  prefixFindings,
  gateway = null,
}: DeviceBootReadinessInput): DeviceBootReadiness {
  const findings: BootReadinessFinding[] = [];

  if (prefixFindings !== null && selected !== null) {
    for (const f of prefixFindings) findings.push({ ...f, source: 'hub-prefix', prefixId: selected.id });
  } else if (trail.pxeMac !== null && trail.zoneId !== null) {
    // a missing data MAC or an unresolved zone is already reported once by trailFindings through the trail readError
    findings.push({
      code: TRAIL_BOOT_CODES.unevaluated,
      severity: bootCodeSpec(TRAIL_BOOT_CODES.unevaluated).severity,
      message: 'No prefix contains the data address and the zone has no PRIMARY prefix.',
      source: 'hub-prefix',
      prefixId: null,
    });
  }

  if (gateway !== null && gateway.misattributedInterfaces.length > 0) {
    findings.push({
      code: BOOT_CODE.addressNotOnNic,
      severity: bootCodeSpec(BOOT_CODE.addressNotOnNic).severity,
      message: `${subject} holds addresses on interfaces without a MAC (${gateway.misattributedInterfaces.join(', ')}), which the rendered netplan leaves out.`,
      source: 'hub-prefix',
      prefixId: null,
    });
  }
  // a fallback caused by the rows alone is ONB-01's, so PXE-117 would name the wrong cause there
  if (
    gateway !== null &&
    selected !== null &&
    gateway.wouldFallBackToDhcp &&
    !gateway.addressesReachNoNic &&
    hasNoDhcpService(gateway.prefixDhcpMode, gateway.zoneServesDhcp)
  ) {
    findings.push(
      fallbackFinding(
        `The live netplan for ${subject} falls back to DHCP because none of its addresses reach a NIC through a prefix, and the prefix serves no DHCP.`,
        selected.id,
      ),
    );
  }

  const since = trail.bootExpected.since;
  for (const f of trailFindings(trail.trail, subject, {
    bootExpectedSinceMs: since === null ? null : Date.parse(since),
    graceMs: BOOT_GRACE_MS,
  })) {
    findings.push({ ...f, source: 'boot-trail', prefixId: null });
  }

  return {
    deviceId,
    prefixId: selected?.id ?? null,
    prefixSelection: selected?.selection ?? 'none',
    pxeMac: trail.pxeMac,
    pxeInterface: trail.pxeInterface,
    pxeMacSource: trail.pxeMacSource,
    bmcAddress,
    findings: findings.sort(byCode),
    evaluated: {
      hubPrefix: prefixFindings !== null && selected !== null,
      bootTrail: trail.trail.readError === null,
      bootedWithoutDhcp: trail.trail.chainAtMs !== null && trail.trail.pxe === null,
      gateway: gateway !== null,
    },
    trail: trail.trail,
  };
}

export interface ZoneBootPrefixInput {
  id: string;
  cidr: string;
  role: IpamRole | null;
  config: PrefixDhcpConfig;
  gateway: PrefixGateway | null;
}

interface ZoneBootReadinessInputFields {
  zoneId: string;
  prefixes: ZoneBootPrefixInput[];
  checkedAt: string;
}

/** The presence list — null when the zone controller presence could not be read — under its new key `zctrls`,
 * or under the deprecated `bridges` key for a caller that has not moved yet. */
export type ZoneBootReadinessInput = ZoneBootReadinessInputFields &
  (
    | { zctrls: ZoneControllerDhcpHealth[] | null }
    | { /** @deprecated Use `zctrls`. */ bridges: ZoneControllerDhcpHealth[] | null }
  );

/** true when an online zone controller reports it answers DHCP, false when none does, null when no online zone controller can say. */
export function zoneServesDhcp(zctrls: ZoneControllerDhcpHealth[] | null): boolean | null {
  if (zctrls === null) return null;
  const online = zctrls.filter((z) => z.online);
  if (online.some((z) => z.dhcp?.answering === true)) return true;
  return online.some((z) => z.dhcp === null) ? null : false;
}

function zctrlFindings(zctrls: ZoneControllerDhcpHealth[] | null): BootReadinessFinding[] {
  const finding = (code: BootCode, message: string): BootReadinessFinding => ({
    code,
    severity: bootCodeSpec(code).severity,
    message,
    source: 'bridge-health',
    prefixId: null,
  });
  if (zctrls === null) {
    return [
      finding(
        TRAIL_BOOT_CODES.unevaluated,
        'Zone controller presence for this zone could not be read, so whether a zone controller answers DHCP is unknown.',
      ),
    ];
  }
  const online = zctrls.filter((z) => z.online);
  if (online.length === 0) {
    return [
      finding(
        BOOT_CODE.bridgeNotAnswering,
        `No zone controller of this zone is online (${zctrls.length} registered), so nothing answers DHCP.`,
      ),
    ];
  }
  const serves = zoneServesDhcp(zctrls);
  if (serves === true) return [];
  if (serves === null) {
    const unknown = online.filter((z) => z.dhcp === null).length;
    return [
      finding(
        TRAIL_BOOT_CODES.unevaluated,
        `${unknown} of ${online.length} online zone controllers predate the DHCP health report, so whether the zone answers DHCP is unknown.`,
      ),
    ];
  }
  const leader = online.find((z) => z.isLeader)?.instanceId ?? 'none';
  return [
    finding(
      BOOT_CODE.bridgeNotAnswering,
      `None of the ${online.length} online zone controllers is answering DHCP; leader: ${leader}.`,
    ),
  ];
}

export function zoneBootReadiness(input: ZoneBootReadinessInput): ZoneBootReadiness {
  const { zoneId, prefixes, checkedAt } = input;
  // a caller that still passes the old key reads as the new one, so an out-of-tree call keeps working
  const zctrls = 'zctrls' in input ? input.zctrls : input.bridges;
  const serves = zoneServesDhcp(zctrls);
  const findings: BootReadinessFinding[] = zctrlFindings(zctrls);

  const primary = prefixes.filter((p) => p.role === 'PRIMARY');
  if (primary.length === 0) {
    findings.push({
      code: TRAIL_BOOT_CODES.unevaluated,
      severity: bootCodeSpec(TRAIL_BOOT_CODES.unevaluated).severity,
      message: 'The zone has no PRIMARY prefix, so the gateway check has nothing to evaluate.',
      source: 'hub-prefix',
      prefixId: null,
    });
  }

  for (const prefix of prefixes) {
    for (const f of zonePrefixFindings(prefix.config)) {
      findings.push({ ...f, source: 'hub-prefix', prefixId: prefix.id });
    }
    // served DHCP does not excuse this: the DHCP atom takes its router from the same live gateway row
    if (prefix.role === 'PRIMARY' && prefix.gateway === null) {
      findings.push(
        fallbackFinding(
          `Prefix ${prefix.cidr} has no live gateway; every commissioned device on it will fall back to DHCP`,
          prefix.id,
        ),
      );
    }
  }

  const evaluated = { bridgeHealth: zctrls !== null, gateway: primary.length > 0, checkedAt };
  return {
    zoneId,
    ready: evaluated.bridgeHealth && evaluated.gateway && findings.every((f) => f.severity !== 'error'),
    zoneServesDhcp: serves,
    // the response field name is a wire key, so the renamed array keeps it
    bridges: zctrls ?? [],
    prefixes: prefixes.map((p) => ({
      prefixId: p.id,
      cidr: p.cidr,
      role: p.role,
      dhcpMode: p.config.dhcpMode,
      gatewayAddress: p.gateway?.address ?? null,
    })),
    findings: findings.sort(byCode),
    evaluated,
  };
}
