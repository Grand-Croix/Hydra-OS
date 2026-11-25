import { SCAN_FAILURE_REASON_LIST } from '@repo/utils';
import { SCAN_SAGA_FAILED_MESSAGE, SCAN_STEP_FAILED_MESSAGE } from 'src/zctrl/lifecycle/network-scan.messages';
import { describe, expect, it } from 'vitest';
import {
  ZCTRL_REASONS,
  SCAN_EXPIRED_MESSAGE,
  SCAN_FAILED_MESSAGE,
  SCAN_MALFORMED_MESSAGE,
  classifyScanFailure,
  isScanSettled,
  scanStepOutputSchema,
  subnetResultFromOutput,
  subnetStateFromPoll,
  withSubnetCounts,
} from '../scan-session';

const SUBNET = '10.0.0.0/24';
const NOW = 1_700_000_000_000;
const HOSTS = {
  '10.0.0.10': { mac: 'AA:BB:CC:DD:EE:01', ipmi: true, redfish: false },
  '10.0.0.11': { mac: '', ipmi: true, redfish: true },
};
const OK_RESULT = { errored: false, results: HOSTS };
const TIMED = { startedAtMs: NOW, runningAtMs: NOW + 1_000, deadlineAtMs: NOW + 121_000, budgetMs: 120_000 };

describe('ZCTRL_REASONS', () => {
  it('is the registry minus the hub-only reasons', () => {
    expect(ZCTRL_REASONS).toEqual(
      SCAN_FAILURE_REASON_LIST.filter((reason) => reason !== 'expired' && reason !== 'unknown'),
    );
  });
});

describe('classifyScanFailure', () => {
  it.each([
    ['discovery_timeout', 'anything'],
    ['nmap_failed', 'anything'],
    ['subnet_too_broad', 'anything'],
  ])('takes the zone-controller code %s over the text', (reason, message) => {
    expect(classifyScanFailure(message, reason)).toBe(reason);
  });

  it.each([
    ['Host discovery timed out for 10.0.0.0/24', 'discovery_timeout'],
    ['nmap scan failed: exit 1', 'nmap_failed'],
    ['scans will not continue: /16 is too broad', 'subnet_too_broad'],
    ['Network scan failed: boom', 'bridge_failed'],
    [SCAN_STEP_FAILED_MESSAGE, 'bridge_failed'],
    [SCAN_SAGA_FAILED_MESSAGE, 'bridge_failed'],
    ['something else entirely', 'unknown'],
  ])('classifies the text %j as %s when the zone controller sent no code', (message, expected) => {
    expect(classifyScanFailure(message)).toBe(expected);
  });

  it('takes the bridge_failed reason over the message text', () => {
    expect(classifyScanFailure('Host discovery timed out for x', 'bridge_failed')).toBe('bridge_failed');
  });

  it('falls back to the text for the zone-controller code scan_failed', () => {
    expect(classifyScanFailure('Host discovery timed out for x', 'scan_failed')).toBe('discovery_timeout');
    expect(classifyScanFailure('No subnet provided', 'scan_failed')).toBe('unknown');
  });

  it('is unknown without a message or a code', () => {
    expect(classifyScanFailure(undefined)).toBe('unknown');
  });
});

describe('scanStepOutputSchema', () => {
  it('unwraps the step output around the per-subnet map', () => {
    const parsed = scanStepOutputSchema.parse({ success: true, subnets_scanned: 1, results: { [SUBNET]: OK_RESULT } });
    expect(parsed).toEqual({ [SUBNET]: OK_RESULT });
  });

  it('accepts a bare per-subnet map', () => {
    expect(scanStepOutputSchema.parse({ [SUBNET]: OK_RESULT })).toEqual({ [SUBNET]: OK_RESULT });
  });

  it('keeps the zone-controller reason and defaults the rest', () => {
    const parsed = scanStepOutputSchema.parse({ results: { [SUBNET]: { errored: true, reason: 'nmap_failed' } } });
    expect(parsed[SUBNET]).toEqual({ errored: true, reason: 'nmap_failed', results: {} });
  });

  it('rejects a map whose entries are not subnet results', () => {
    expect(scanStepOutputSchema.safeParse({ [SUBNET]: 'nope' }).success).toBe(false);
  });
});

describe('subnetResultFromOutput', () => {
  it('reads the subnet by its own key', () => {
    expect(subnetResultFromOutput(SUBNET, { [SUBNET]: OK_RESULT, other: { errored: true, results: {} } })).toBe(
      OK_RESULT,
    );
  });

  it('takes a sole entry spelled differently by the zone controller', () => {
    expect(subnetResultFromOutput(SUBNET, { '10.0.0.0/24 ': OK_RESULT })).toBe(OK_RESULT);
  });

  it('returns null when the subnet is absent from several entries', () => {
    expect(subnetResultFromOutput(SUBNET, { a: OK_RESULT, b: OK_RESULT })).toBeNull();
    expect(subnetResultFromOutput(SUBNET, {})).toBeNull();
  });
});

describe('subnetStateFromPoll', () => {
  it('turns an expired plan into a failed subnet with the expired reason and no timing', () => {
    expect(subnetStateFromPoll(SUBNET, { status: 'expired' }, null)).toEqual({
      subnet: SUBNET,
      status: 'failed',
      startedAtMs: null,
      runningAtMs: null,
      deadlineAtMs: null,
      budgetMs: null,
      completedAtMs: null,
      hostsFound: null,
      knownDevices: null,
      newDevices: null,
      error: { reason: 'expired', message: SCAN_EXPIRED_MESSAGE },
    });
  });

  it('is queued while pending without a running stamp', () => {
    const state = subnetStateFromPoll(SUBNET, { status: 'pending', startedAtMs: NOW }, null);
    expect(state).toMatchObject({
      status: 'queued',
      startedAtMs: NOW,
      runningAtMs: null,
      deadlineAtMs: null,
      error: null,
    });
  });

  it('is discovering once the zone controller reported the step running, carrying the deadline and budget', () => {
    const state = subnetStateFromPoll(SUBNET, { status: 'pending', ...TIMED }, null);
    expect(state).toMatchObject({ status: 'discovering', ...TIMED, completedAtMs: null, hostsFound: null });
  });

  it('classifies a failed plan from its text and keeps the text verbatim', () => {
    const poll = { status: 'failed' as const, ...TIMED, completedAtMs: NOW + 5_000, error: SCAN_STEP_FAILED_MESSAGE };
    expect(subnetStateFromPoll(SUBNET, poll, null)).toMatchObject({
      status: 'failed',
      completedAtMs: NOW + 5_000,
      error: { reason: 'bridge_failed', message: SCAN_STEP_FAILED_MESSAGE },
    });
  });

  it('names a failed plan without text as unknown with the legacy message', () => {
    expect(subnetStateFromPoll(SUBNET, { status: 'failed' }, null).error).toEqual({
      reason: 'unknown',
      message: SCAN_FAILED_MESSAGE,
    });
  });

  it('counts the hosts of a completed subnet and leaves the device counts for the session', () => {
    const poll = { status: 'complete' as const, ...TIMED, completedAtMs: NOW + 5_000, result: { scanResults: {} } };
    expect(subnetStateFromPoll(SUBNET, poll, OK_RESULT)).toEqual({
      subnet: SUBNET,
      status: 'complete',
      ...TIMED,
      completedAtMs: NOW + 5_000,
      hostsFound: 2,
      knownDevices: null,
      newDevices: null,
      error: null,
    });
  });

  it('takes the zone-controller reason on an errored subnet and keeps its text', () => {
    const result = { errored: true, error: 'nmap scan failed: exit 1', reason: 'nmap_failed', results: {} };
    expect(subnetStateFromPoll(SUBNET, { status: 'complete' }, result).error).toEqual({
      reason: 'nmap_failed',
      message: 'nmap scan failed: exit 1',
    });
  });

  it('classifies an errored subnet from its text when the zone controller sent no reason', () => {
    const result = { errored: true, error: 'Host discovery timed out for 10.0.0.0/24', results: {} };
    expect(subnetStateFromPoll(SUBNET, { status: 'complete' }, result).error).toEqual({
      reason: 'discovery_timeout',
      message: 'Host discovery timed out for 10.0.0.0/24',
    });
  });

  it('fails a completed plan whose output could not be read', () => {
    expect(subnetStateFromPoll(SUBNET, { status: 'complete' }, null).error).toEqual({
      reason: 'unknown',
      message: SCAN_MALFORMED_MESSAGE,
    });
  });
});

describe('isScanSettled', () => {
  it('settles complete and failed only', () => {
    expect(isScanSettled(subnetStateFromPoll(SUBNET, { status: 'complete' }, OK_RESULT))).toBe(true);
    expect(isScanSettled(subnetStateFromPoll(SUBNET, { status: 'expired' }, null))).toBe(true);
    expect(isScanSettled(subnetStateFromPoll(SUBNET, { status: 'pending' }, null))).toBe(false);
    expect(isScanSettled(subnetStateFromPoll(SUBNET, { status: 'pending', ...TIMED }, null))).toBe(false);
  });
});

describe('withSubnetCounts', () => {
  it('counts the known and new hosts of a completed subnet', () => {
    const state = subnetStateFromPoll(SUBNET, { status: 'complete' }, OK_RESULT);
    const counted = withSubnetCounts(state, OK_RESULT, new Set(['10.0.0.10']), new Set(['10.0.0.11']));
    expect(counted).toMatchObject({ hostsFound: 2, knownDevices: 1, newDevices: 1 });
  });

  it('leaves a failed subnet untouched', () => {
    const state = subnetStateFromPoll(SUBNET, { status: 'expired' }, null);
    expect(withSubnetCounts(state, null, new Set(), new Set())).toBe(state);
  });
});
