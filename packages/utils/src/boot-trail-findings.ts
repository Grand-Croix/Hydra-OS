import { BOOT_CODE, type BootCode, type BootFinding, bootCodeSpec } from './boot-codes';

export const PXE_OUTCOMES = [
  'offered',
  'refused-allowlist',
  'no-subnet',
  'leased',
  'leased-no-boot',
  'no-address',
  'nak',
] as const;
export type PxeOutcome = (typeof PXE_OUTCOMES)[number];

// what the hub reports for a zone controller outcome this build does not know; the zone controller never writes it
export const UNRECOGNIZED_PXE_OUTCOME = 'unrecognized';
export const TRAIL_PXE_OUTCOMES = [...PXE_OUTCOMES, UNRECOGNIZED_PXE_OUTCOME] as const;
export type TrailPxeOutcome = (typeof TRAIL_PXE_OUTCOMES)[number];

export function isPxeOutcome(value: string): value is PxeOutcome {
  return PXE_OUTCOMES.some((outcome) => outcome === value);
}

export interface BootTrailInput {
  pxe: { outcome: TrailPxeOutcome; atMs: number } | null;
  chainReached: boolean | null;
  chainAtMs: number | null;
  readError: string | null;
}

export interface TrailFindingOptions {
  /** null: no network boot is expected, so silence is not a finding. 0: always expected, the lab's rule. */
  bootExpectedSinceMs: number | null;
  graceMs: number;
  nowMs?: number;
}

export const TRAIL_BOOT_CODES = {
  unevaluated: BOOT_CODE.unevaluated,
  noSubnet: BOOT_CODE.noDhcpSubnet,
  refused: BOOT_CODE.refused,
  silent: BOOT_CODE.silent,
} as const satisfies Record<string, BootCode>;

/** Codes scoped to one hub prefix; the web app links these to the prefix DHCP settings page. */
export const PREFIX_FINDING_CODES: readonly BootCode[] = [
  BOOT_CODE.noDhcpSubnet,
  BOOT_CODE.noBootFile,
  BOOT_CODE.allowlistExcludes,
  BOOT_CODE.authoritativeBesideDhcp,
  BOOT_CODE.proxyWithoutAuthority,
];

const iso = (ms: number): string => new Date(ms).toISOString();

function finding(code: BootCode, message: string): BootFinding {
  return { code, severity: bootCodeSpec(code).severity, message };
}

// keyed off the outcome union, so a new zone controller decision is a compile error rather than a silent pass;
// the lease-time codes stay out of TRAIL_BOOT_CODES, which the lab spreads under a pinned key set
const DECIDED: Record<TrailPxeOutcome, ((subject: string, at: string) => BootFinding) | null> = {
  offered: null,
  leased: null,
  unrecognized: null,
  'refused-allowlist': (subject, at) =>
    finding(
      TRAIL_BOOT_CODES.refused,
      `The zone controller refused the PXE request from ${subject} at ${at}: its MAC is not in the proxy allowlist.`,
    ),
  'no-subnet': (subject, at) =>
    finding(
      TRAIL_BOOT_CODES.noSubnet,
      `The zone controller had no DHCP subnet to answer the PXE request from ${subject} at ${at}.`,
    ),
  'leased-no-boot': (subject, at) =>
    finding(
      BOOT_CODE.noBootFile,
      `The zone controller leased an address to ${subject} at ${at} but its prefix offers no boot file.`,
    ),
  'no-address': (subject, at) =>
    finding(
      BOOT_CODE.poolExhausted,
      `The zone controller had no free address for the PXE request from ${subject} at ${at}.`,
    ),
  nak: (subject, at) =>
    finding(BOOT_CODE.nak, `The zone controller refused the address ${subject} asked for at ${at}.`),
};

export function trailFindings(trail: BootTrailInput, subject: string, options: TrailFindingOptions): BootFinding[] {
  if (trail.readError !== null) {
    return [
      finding(TRAIL_BOOT_CODES.unevaluated, `The PXE trail for ${subject} could not be read (${trail.readError}).`),
    ];
  }
  const since = options.bootExpectedSinceMs;
  const now = options.nowMs ?? Date.now();
  const expected = since !== null && now >= since + options.graceMs;
  // a chain hit at or after the expected boot proves the boot happened, whatever the zone controller decided
  const booted = since !== null && trail.chainAtMs !== null && trail.chainAtMs >= since;
  if (trail.pxe === null) {
    if (since === null || !expected || booted) return [];
    return [
      finding(
        TRAIL_BOOT_CODES.silent,
        `No PXE request from ${subject} has reached the zone controller since a network boot was expected at ${iso(since)}.`,
      ),
    ];
  }
  if (since !== null && expected && !booted && trail.pxe.atMs < since) {
    return [
      finding(
        TRAIL_BOOT_CODES.silent,
        `The last PXE request from ${subject} at ${iso(trail.pxe.atMs)} predates the network boot expected at ${iso(since)}.`,
      ),
    ];
  }
  const decided = DECIDED[trail.pxe.outcome];
  return decided === null ? [] : [decided(subject, iso(trail.pxe.atMs))];
}
