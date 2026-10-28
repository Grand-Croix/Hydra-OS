export interface ScanFailureReasonSpec {
  title: string;
  /** What the operator can do about it. Rendered verbatim: neither the hub nor the web writes remedy text. */
  remedy: string;
}

const REASONS = {
  discovery_timeout: {
    title: 'Host discovery timed out',
    remedy:
      'The bridge could not finish host discovery within its budget. Unreachable addresses slow it down: scan a narrower range, or add a reject route on the bridge host for the unused part of the subnet.',
  },
  nmap_failed: {
    title: 'nmap failed on the bridge',
    remedy: "nmap exited with an error. The bridge's message is shown below; check the bridge logs for this scan.",
  },
  subnet_too_broad: {
    title: 'Subnet too broad',
    remedy: 'The bridge refuses masks of /16 or wider. Split the range into /17 or narrower subnets and scan those.',
  },
  bridge_failed: {
    title: 'The bridge did not finish the scan',
    remedy: "The scan failed before it produced a result. Check that the zone's bridge is online, then rescan.",
  },
  expired: {
    title: 'Result expired',
    remedy: 'The subnet result was not read within an hour of the scan. Rescan the subnet.',
  },
  unknown: {
    title: 'Scan failed',
    remedy: 'The bridge reported a failure it did not classify. Its message is shown below.',
  },
} satisfies Record<string, ScanFailureReasonSpec>;

export type ScanFailureReason = keyof typeof REASONS;

export const SCAN_FAILURE_REASONS: Readonly<Record<ScanFailureReason, ScanFailureReasonSpec>> = Object.freeze(REASONS);

function isScanFailureReason(key: string): key is ScanFailureReason {
  return key in REASONS;
}

const [first, ...rest] = Object.keys(REASONS).filter(isScanFailureReason);
if (first === undefined) throw new Error('empty scan failure reason registry');

export const SCAN_FAILURE_REASON_LIST: readonly [ScanFailureReason, ...ScanFailureReason[]] = [first, ...rest];

export function scanFailureSpec(reason: ScanFailureReason): ScanFailureReasonSpec {
  const spec = SCAN_FAILURE_REASONS[reason];
  if (spec === undefined) throw new Error(`unknown scan failure reason ${JSON.stringify(reason)}`);
  return spec;
}
