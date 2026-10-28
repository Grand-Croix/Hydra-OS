import type { CommissioningProgressItem, SagaStep, ScannedDevice } from '@repo/api-client';
import { rowStatus } from '@repo/domain-ui/components/onboarding-status-cell';
import type { OnboardingState } from '@repo/domain-ui/hooks/onboarding-attempt';
import { BOOT_CODES } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import { deriveCommissioningStatus } from '../model';
import {
  bootCodeInText,
  commissionRowState,
  countByStage,
  failedStepCode,
  isAttemptInFlight,
  scannedRowState,
  stageOf,
  type UnifiedRow,
} from '../row-state';

const NOW = Date.parse('2026-09-22T14:10:00.000Z');
const SCANNED_AT = '2026-09-22T14:00:00.000Z';
const ENDED_AT = '2026-09-22T14:08:00.000Z';

function device(overrides: Partial<ScannedDevice> = {}): ScannedDevice {
  return {
    id: null,
    bmcMac: '3C:EC:EF:AA:BB:CC',
    bmcIp: '10.99.1.22',
    nicMac: '',
    nicIp: '',
    hasIpmi: true,
    hasRedfish: true,
    serial: '',
    boardSerial: '',
    chassisSerial: '',
    manufacturer: '',
    enriched: false,
    enrichmentRead: 'ok',
    commissioningStatus: 'Detected',
    ...overrides,
  };
}

function scanned(over: {
  device?: Partial<ScannedDevice>;
  attempt?: OnboardingState | null;
  validatedAt?: string | null;
}) {
  return scannedRowState({
    device: device(over.device),
    attempt: over.attempt ?? null,
    attemptEndedAt: over.attempt === undefined || over.attempt === null ? null : ENDED_AT,
    validatedAt: over.validatedAt ?? null,
    scannedAt: SCANNED_AT,
  });
}

function step(overrides: Partial<SagaStep> = {}): SagaStep {
  return {
    name: 'step',
    operation: 'Step',
    status: 'pending',
    phase: 'commission',
    startedAt: null,
    completedAt: null,
    error: null,
    deadlineAtMs: null,
    ...overrides,
  };
}

function item(overrides: Partial<CommissioningProgressItem> = {}): CommissioningProgressItem {
  return {
    deviceId: 'dev-1',
    bmcMac: '52:54:00:AA:BB:CC',
    bmcIp: '10.99.1.31',
    nicMac: null,
    nicIp: null,
    serial: null,
    deviceStatus: 'PLANNED',
    zoneId: 'zone-1',
    zoneOnline: true,
    lifecycleFailed: false,
    lifecycleQualified: false,
    sagaSteps: [],
    cancelledAttempts: 0,
    createdAt: '2026-09-22T13:00:00.000Z',
    updatedAt: '2026-09-22T13:00:00.000Z',
    ...overrides,
  };
}

function progressRow(overrides: Partial<CommissioningProgressItem> = {}) {
  const value = item(overrides);
  const status = deriveCommissioningStatus(value, NOW);
  return { status, state: commissionRowState(value, status) };
}

const waiting: OnboardingState = {
  kind: 'waiting',
  startedAt: NOW - 30_000,
  deadlineAt: NOW + 150_000,
  step: 'wait_for_dhcp_offer',
  operation: 'Wait for a DHCP request',
};

describe('scannedRowState', () => {
  it('is Detected with the scan time when nothing has happened yet', () => {
    expect(scanned({})).toEqual({ kind: 'detected', scannedAt: SCANNED_AT });
    expect(rowStatus(scanned({}), NOW).line).toBe('Scanned 10 min ago');
  });

  it('is Starting and Waiting while the attempt runs', () => {
    expect(scanned({ attempt: { kind: 'starting' } })).toEqual({ kind: 'enrich', attempt: { kind: 'starting' } });
    const row = rowStatus(scanned({ attempt: waiting }), NOW);
    expect(row).toMatchObject({ label: 'Waiting', line: 'Wait for a DHCP request', deadlineAtMs: NOW + 150_000 });
  });

  it('is Enriched with the discovery time once the facts arrived without a warning', () => {
    const state = scanned({ device: { enriched: true }, attempt: { kind: 'succeeded', warning: null } });
    expect(state).toEqual({ kind: 'enriched', discoveredAt: ENDED_AT });
    expect(rowStatus(state, NOW).line).toBe('Discovery facts 2 min ago');
  });

  it('dates facts the scan itself brought back to the scan', () => {
    expect(scanned({ device: { enriched: true } })).toEqual({ kind: 'enriched', discoveredAt: SCANNED_AT });
  });

  it('keeps the attempt on the row when the facts arrived with a warning, until the operator validates', () => {
    const attempt: OnboardingState = { kind: 'succeeded', warning: { code: 'PXE-117', message: 'no route' } };
    expect(scanned({ device: { enriched: true }, attempt })).toEqual({ kind: 'enrich', attempt });
    expect(rowStatus(scanned({ device: { enriched: true }, attempt }), NOW)).toMatchObject({
      label: 'Enriched',
      variant: 'warning',
      line: `PXE-117 ${BOOT_CODES['PXE-117'].title}`,
    });
    expect(scanned({ device: { enriched: true }, attempt, validatedAt: ENDED_AT })).toEqual({
      kind: 'ready',
      validatedAt: ENDED_AT,
    });
  });

  it('is Ready once validated', () => {
    expect(scanned({ device: { enriched: true }, validatedAt: ENDED_AT })).toEqual({
      kind: 'ready',
      validatedAt: ENDED_AT,
    });
  });

  it('shows the failed, gave-up and unknown attempts as they are', () => {
    for (const attempt of [
      { kind: 'failed', code: 'PXE-110', message: 'refused' },
      { kind: 'gaveUp', message: 'gave up' },
      { kind: 'unknown', message: 'Saga finished, no discovery data', stillRunning: false },
    ] satisfies OnboardingState[]) {
      expect(scanned({ attempt })).toEqual({ kind: 'enrich', attempt });
    }
    expect(rowStatus(scanned({ attempt: { kind: 'gaveUp', message: 'x' } }), NOW).line).toBe(
      `PXE-116 ${BOOT_CODES['PXE-116'].title}`,
    );
  });

  it('reads a stopped attempt as stopped, not failed', () => {
    const attempt: OnboardingState = { kind: 'stopped', message: 'Cancelled by operator' };
    const state = scanned({ attempt });
    expect(state).toEqual({ kind: 'enrich', attempt });
    expect(rowStatus(state, NOW)).toMatchObject({ label: 'Stopped', line: 'Cancelled by operator' });
    expect(stageOf(state)).toBe('scanned');
    expect(isAttemptInFlight(attempt)).toBe(false);
  });

  it('lets a succeeded attempt stand when the facts cannot be read', () => {
    const attempt: OnboardingState = { kind: 'succeeded', warning: null };
    expect(scanned({ device: { enrichmentRead: 'unavailable' }, attempt })).toEqual({ kind: 'enrich', attempt });
  });
});

describe('bootCodeInText', () => {
  it('reads the first registry code out of a failed step error', () => {
    expect(bootCodeInText('Brokkr Live OS did not become ready: PXE-117 (network): no default route')).toBe('PXE-117');
  });
  it('is null without a code or for a code this build does not know', () => {
    expect(bootCodeInText('timed out')).toBeNull();
    expect(bootCodeInText(null)).toBeNull();
    expect(bootCodeInText('PXE-999: made up')).toBeNull();
    expect(bootCodeInText('ONB-02 The installed OS never phoned home within 30m 0s')).toBe('ONB-02');
  });
});

describe('commissionRowState', () => {
  it('counts down the running wait step with the budget the bridge published', () => {
    const { state } = progressRow({
      sagaSteps: [
        step({ status: 'complete', startedAt: '2026-09-22T13:00:00.000Z', completedAt: '2026-09-22T13:01:00.000Z' }),
        step({
          name: 'wait_for_brokkr_live',
          operation: 'Wait for Brokkr Live OS',
          status: 'running',
          startedAt: new Date(NOW - 800_000).toISOString(),
          deadlineAtMs: NOW + 1_000_000,
        }),
      ],
    });
    expect(state).toMatchObject({
      kind: 'commissioning',
      phase: 'Server Prep',
      operation: 'Wait for Brokkr Live OS',
      deadlineAtMs: NOW + 1_000_000,
      budgetMs: 1_800_000,
      doneSteps: 1,
    });
    expect(rowStatus(state, NOW)).toMatchObject({ label: 'Commissioning', line: 'Wait for Brokkr Live OS' });
  });

  it('reads the phase and the step count while no wait step is running', () => {
    const { state } = progressRow({
      sagaSteps: [
        step({ name: 'ipmi_validation', status: 'complete' }),
        step({ name: 'redfish_standardize', status: 'complete' }),
        step({ name: 'brokkr_live_check', status: 'running', startedAt: '2026-09-22T14:09:00.000Z' }),
      ],
    });
    expect(state).toMatchObject({ kind: 'commissioning', phase: 'Server Prep', deadlineAtMs: null, doneSteps: 2 });
    expect(rowStatus(state, NOW).line).toMatch(/^Server Prep · 2 of \d+ steps$/);
  });

  it('is Stalled past the published deadline and names the wait step', () => {
    const { state } = progressRow({
      sagaSteps: [
        step({
          name: 'wait_for_brokkr_live',
          operation: 'Wait for Brokkr Live OS',
          status: 'running',
          startedAt: '2026-09-22T13:30:00.000Z',
          deadlineAtMs: NOW - 5_000,
        }),
      ],
    });
    expect(state).toEqual({ kind: 'stalled', operation: 'Wait for Brokkr Live OS' });
    expect(rowStatus(state, NOW).line).toBe('Past the Wait for Brokkr Live OS deadline with no step activity');
  });

  it('carries the code a failed wait step named, else the step name and its error', () => {
    const coded = progressRow({
      sagaSteps: [
        step({
          name: 'wait_for_brokkr_live',
          operation: 'Wait for Brokkr Live OS',
          status: 'failed',
          error: 'Brokkr Live OS did not become ready: PXE-117 (network): no default route',
        }),
      ],
    });
    expect(coded.state).toMatchObject({
      kind: 'commissionFailed',
      code: 'PXE-117',
      operation: 'Wait for Brokkr Live OS',
    });
    expect(rowStatus(coded.state, NOW).line).toBe(`PXE-117 ${BOOT_CODES['PXE-117'].title}`);

    const plain = progressRow({
      sagaSteps: [step({ name: 'disk_wipe', operation: 'Wipe all disks', status: 'failed', error: 'nvme0 busy' })],
    });
    expect(plain.state).toEqual({
      kind: 'commissionFailed',
      code: null,
      operation: 'Wipe all disks',
      error: 'nvme0 busy',
    });

    const structured = failedStepCode(
      step({
        name: 'phone_home',
        operation: 'Wait for phone home',
        status: 'failed',
        error: 'expired',
        reason: { code: 'ONB-02', stage: null, detail: 'The installed OS never phoned home within 30m 0s' },
      }),
    );
    expect(structured).toBe('ONB-02');
    expect(failedStepCode(step({ status: 'failed', error: 'PXE-117 (network): no default route' }))).toBe('PXE-117');
    expect(failedStepCode(null)).toBeNull();
    expect(rowStatus(plain.state, NOW).line).toBe('Wipe all disks: nvme0 busy');
  });

  it('is Unknown with the no-server line when the saga finished without a qualified server', () => {
    const { status, state } = progressRow({ sagaSteps: [step({ phase: 'deprovision', status: 'complete' })] });
    expect(status).toBe('NoServer');
    expect(state).toEqual({ kind: 'noServer' });
    expect(rowStatus(state, NOW)).toMatchObject({ label: 'Unknown', line: 'Job finished but no server record exists' });
  });

  it('is Done from the durable marker', () => {
    expect(progressRow({ lifecycleQualified: true }).state).toEqual({ kind: 'done' });
  });
});

describe('stageOf / countByStage', () => {
  it('places every row state in exactly one strip chip', () => {
    expect(stageOf({ kind: 'detected', scannedAt: SCANNED_AT })).toBe('scanned');
    expect(stageOf({ kind: 'enrich', attempt: { kind: 'starting' } })).toBe('waiting');
    expect(stageOf({ kind: 'enrich', attempt: waiting })).toBe('waiting');
    expect(stageOf({ kind: 'enrich', attempt: { kind: 'succeeded', warning: null } })).toBe('enriched');
    expect(stageOf({ kind: 'enrich', attempt: { kind: 'succeeded', warning: { code: 'PXE-117', message: '' } } })).toBe(
      'attention',
    );
    expect(stageOf({ kind: 'enrich', attempt: { kind: 'failed', code: null, message: 'x' } })).toBe('attention');
    expect(stageOf({ kind: 'enrich', attempt: { kind: 'unknown', message: 'x', stillRunning: true } })).toBe(
      'attention',
    );
    expect(stageOf({ kind: 'enriched', discoveredAt: ENDED_AT })).toBe('enriched');
    expect(stageOf({ kind: 'ready', validatedAt: ENDED_AT })).toBe('enriched');
    expect(
      stageOf({
        kind: 'commissioning',
        phase: 'Server Prep',
        operation: null,
        deadlineAtMs: null,
        budgetMs: null,
        doneSteps: 1,
        totalSteps: 2,
      }),
    ).toBe('commissioning');
    expect(stageOf({ kind: 'stalled', operation: null })).toBe('attention');
    expect(stageOf({ kind: 'commissionFailed', code: null, operation: null, error: null })).toBe('attention');
    expect(stageOf({ kind: 'noServer' })).toBe('attention');
    expect(stageOf({ kind: 'done' })).toBe('done');
  });

  it('counts the rows per chip so the counts sum to the row count', () => {
    const rows: UnifiedRow[] = [
      {
        kind: 'scanned',
        key: 'a',
        device: device(),
        attemptId: null,
        state: { kind: 'detected', scannedAt: SCANNED_AT },
      },
      { kind: 'scanned', key: 'b', device: device(), attemptId: 'j1', state: { kind: 'enrich', attempt: waiting } },
      { kind: 'progress', key: 'c', item: item(), status: 'Done', state: { kind: 'done' } },
    ];
    const counts = countByStage(rows);
    expect(counts).toEqual({ scanned: 1, waiting: 1, enriched: 0, attention: 0, commissioning: 0, done: 1 });
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(rows.length);
  });
});

describe('isAttemptInFlight', () => {
  it('is true only while the attempt can still change on its own', () => {
    expect(isAttemptInFlight(null)).toBe(false);
    expect(isAttemptInFlight({ kind: 'starting' })).toBe(true);
    expect(isAttemptInFlight(waiting)).toBe(true);
    expect(isAttemptInFlight({ kind: 'unknown', message: 'x', stillRunning: true })).toBe(true);
    expect(isAttemptInFlight({ kind: 'unknown', message: 'x', stillRunning: false })).toBe(false);
    expect(isAttemptInFlight({ kind: 'succeeded', warning: null })).toBe(false);
    expect(isAttemptInFlight({ kind: 'failed', code: null, message: 'x' })).toBe(false);
  });
});
