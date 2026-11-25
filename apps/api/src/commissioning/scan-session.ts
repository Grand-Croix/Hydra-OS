import type { ScanSubnetState } from '@repo/api-client';
import { SCAN_FAILURE_REASON_LIST, type ScanFailureReason } from '@repo/utils';
import { SCAN_SAGA_FAILED_MESSAGE, SCAN_STEP_FAILED_MESSAGE } from 'src/zctrl/lifecycle/network-scan.messages';
import type { NetworkScanPollResult } from 'src/zctrl/lifecycle/network-scan.service';
import { z } from 'zod';

export const SCAN_FAILED_MESSAGE = 'scan failed';
export const SCAN_EXPIRED_MESSAGE = 'Scan result expired before it was read';
export const SCAN_MALFORMED_MESSAGE = 'Scan returned malformed results';

export const scanSubnetResultSchema = z.object({
  errored: z.boolean().optional().default(false),
  // the zone controller's failure text and reason code for an errored subnet, when its output carries them
  error: z.string().optional(),
  reason: z.string().optional(),
  results: z
    .record(
      z.object({
        mac: z.string().optional().default(''),
        ipmi: z.boolean().optional().default(false),
        redfish: z.boolean().optional().default(false),
      }),
    )
    .optional()
    .default({}),
});
export type ScanSubnetResult = z.infer<typeof scanSubnetResultSchema>;

export const scanResultsMapSchema = z.record(scanSubnetResultSchema);
export type ScanResultsMap = z.infer<typeof scanResultsMapSchema>;

// the step wraps the per-subnet map in `results`; a bare map is accepted too, as the hub always has
export const scanStepOutputSchema = z.union([
  z.object({ results: scanResultsMapSchema }).transform((output) => output.results),
  scanResultsMapSchema,
]);

// one plan scans one subnet, so a sole entry is that subnet however the zone controller spelled it
export function subnetResultFromOutput(subnet: string, output: ScanResultsMap): ScanSubnetResult | null {
  const direct = output[subnet];
  if (direct !== undefined) return direct;
  const [sole, ...rest] = Object.values(output);
  return sole !== undefined && rest.length === 0 ? sole : null;
}

type ZctrlScanFailureReason = Exclude<ScanFailureReason, 'expired' | 'unknown'>;

// expired and unknown are the hub's own verdicts; every other registry reason is one the zone controller sends
function isZctrlScanFailureReason(reason: ScanFailureReason): reason is ZctrlScanFailureReason {
  return reason !== 'expired' && reason !== 'unknown';
}

export const ZCTRL_REASONS: readonly ZctrlScanFailureReason[] =
  SCAN_FAILURE_REASON_LIST.filter(isZctrlScanFailureReason);

// text fallbacks for a zone controller that predates the reason code
const TEXT_RULES: ReadonlyArray<readonly [RegExp, ScanFailureReason]> = [
  [/timed out/, 'discovery_timeout'],
  [/^nmap scan failed/, 'nmap_failed'],
  [/too broad/, 'subnet_too_broad'],
  [/^Network scan failed:/, 'bridge_failed'],
];

const HUB_FAILURE_MESSAGES: ReadonlySet<string> = new Set([SCAN_STEP_FAILED_MESSAGE, SCAN_SAGA_FAILED_MESSAGE]);

export function classifyScanFailure(message: string | undefined, reason?: string): ScanFailureReason {
  const fromZctrl = ZCTRL_REASONS.find((known) => known === reason);
  if (fromZctrl !== undefined) return fromZctrl;
  if (message === undefined) return 'unknown';
  if (HUB_FAILURE_MESSAGES.has(message)) return 'bridge_failed';
  const rule = TEXT_RULES.find(([pattern]) => pattern.test(message));
  return rule === undefined ? 'unknown' : rule[1];
}

const NO_COUNTS = { hostsFound: null, knownDevices: null, newDevices: null };

function timingOf(poll: NetworkScanPollResult) {
  if (poll.status === 'expired') {
    return { startedAtMs: null, runningAtMs: null, deadlineAtMs: null, budgetMs: null, completedAtMs: null };
  }
  return {
    startedAtMs: poll.startedAtMs ?? null,
    runningAtMs: poll.runningAtMs ?? null,
    deadlineAtMs: poll.deadlineAtMs ?? null,
    budgetMs: poll.budgetMs ?? null,
    completedAtMs: poll.completedAtMs ?? null,
  };
}

function failedState(
  subnet: string,
  poll: NetworkScanPollResult,
  reason: ScanFailureReason,
  message: string,
): ScanSubnetState {
  return { subnet, status: 'failed', ...timingOf(poll), ...NO_COUNTS, error: { reason, message } };
}

/** `result` is the plan's parsed output for this subnet; null for a plan that has none or whose output was malformed. */
export function subnetStateFromPoll(
  subnet: string,
  poll: NetworkScanPollResult,
  result: ScanSubnetResult | null,
): ScanSubnetState {
  switch (poll.status) {
    case 'expired':
      return failedState(subnet, poll, 'expired', SCAN_EXPIRED_MESSAGE);
    case 'pending':
      return {
        subnet,
        status: poll.runningAtMs === undefined ? 'queued' : 'discovering',
        ...timingOf(poll),
        ...NO_COUNTS,
        error: null,
      };
    case 'failed':
      return failedState(subnet, poll, classifyScanFailure(poll.error), poll.error ?? SCAN_FAILED_MESSAGE);
    case 'complete':
      if (result === null) return failedState(subnet, poll, 'unknown', SCAN_MALFORMED_MESSAGE);
      if (result.errored) {
        return failedState(
          subnet,
          poll,
          classifyScanFailure(result.error, result.reason),
          result.error ?? SCAN_FAILED_MESSAGE,
        );
      }
      return {
        subnet,
        status: 'complete',
        ...timingOf(poll),
        hostsFound: Object.keys(result.results).length,
        knownDevices: null,
        newDevices: null,
        error: null,
      };
  }
}

export function isScanSettled(state: ScanSubnetState): boolean {
  return state.status === 'complete' || state.status === 'failed';
}

export function withSubnetCounts(
  state: ScanSubnetState,
  result: ScanSubnetResult | null,
  knownIps: ReadonlySet<string>,
  newIps: ReadonlySet<string>,
): ScanSubnetState {
  if (state.status !== 'complete' || result === null) return state;
  const ips = Object.keys(result.results);
  return {
    ...state,
    knownDevices: ips.filter((ip) => knownIps.has(ip)).length,
    newDevices: ips.filter((ip) => newIps.has(ip)).length,
  };
}
