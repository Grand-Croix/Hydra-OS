import { JobType, LifecycleJobPhase } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import {
  LifecycleJobEventSchema,
  LifecycleJobKindSchema,
  LifecycleJobPhaseSchema,
  parseSagaPlanManifest,
  SagaPlanManifestSchema,
} from '../jobs';

const EVENT = {
  id: 'e-1',
  sagaName: 'enrich_via_pxe',
  stepName: 'wait_for_dhcp_offer',
  operation: 'Wait for the DHCP offer',
  eventType: 'stage_changed',
  status: 'running',
  result: null,
  error: null,
  attempt: 0,
  deadlineAtMs: null,
  warning: null,
  occurredAt: '2026-09-21T10:00:00.000Z',
  recordedAt: '2026-09-21T10:00:01.000Z',
  origin: 'bridge',
};

describe('LifecycleJobEventSchema', () => {
  it('requires deadlineAtMs as a nullable but non-optional field', () => {
    expect(LifecycleJobEventSchema.safeParse(EVENT).success).toBe(true);
    const { deadlineAtMs: _deadline, ...withoutDeadline } = EVENT;
    expect(LifecycleJobEventSchema.safeParse(withoutDeadline).success).toBe(false);
  });

  it('requires warning as a nullable but non-optional field', () => {
    const { warning: _warning, ...withoutWarning } = EVENT;
    expect(LifecycleJobEventSchema.safeParse(withoutWarning).success).toBe(false);
  });

  it('accepts a deadline in epoch milliseconds and a coded warning', () => {
    const parsed = LifecycleJobEventSchema.parse({
      ...EVENT,
      deadlineAtMs: 1_790_000_000_000,
      warning: { code: 'PXE-117', message: 'The kernel fell back to DHCP' },
    });
    expect(parsed.deadlineAtMs).toBe(1_790_000_000_000);
    expect(parsed.warning).toEqual({ code: 'PXE-117', message: 'The kernel fell back to DHCP' });
  });

  it('rejects a warning without a code', () => {
    expect(LifecycleJobEventSchema.safeParse({ ...EVENT, warning: { message: 'no code' } }).success).toBe(false);
  });
});

describe('LifecycleJobKindSchema', () => {
  it('derives its options from the prisma JobType enum', () => {
    expect([...LifecycleJobKindSchema.options].sort()).toEqual(Object.values(JobType).sort());
  });
});

describe('LifecycleJobPhaseSchema', () => {
  it('derives its options from the prisma LifecycleJobPhase enum', () => {
    expect([...LifecycleJobPhaseSchema.options].sort()).toEqual(
      Object.values(LifecycleJobPhase).sort(),
    );
  });
});

describe('parseSagaPlanManifest', () => {
  const manifest = {
    steps: [
      { step_name: 'power_off', operation: 'Power off server', group: 'power_cycle' },
      { step_name: 'wait_for_dhcp_offer', operation: null, group: null },
    ],
  };

  it('reads the plan steps in order', () => {
    expect(parseSagaPlanManifest(manifest)).toEqual(manifest);
  });

  it('keeps a group id this build does not know', () => {
    const newer = { steps: [{ step_name: 'flash', operation: 'Flash firmware', group: 'firmware' }] };
    expect(parseSagaPlanManifest(newer)).toEqual(newer);
  });

  it('returns null for a result that is not a plan', () => {
    expect(parseSagaPlanManifest(null)).toBeNull();
    expect(parseSagaPlanManifest({ deadline_at_ms: 1 })).toBeNull();
    expect(parseSagaPlanManifest({ steps: [{ step_name: 'power_off' }] })).toBeNull();
  });

  it('drops keys the schema does not declare', () => {
    const extended = { ...manifest, bmc_ip: '10.0.0.4', steps: [{ ...manifest.steps[0], token: 'x' }] };
    expect(SagaPlanManifestSchema.parse(extended)).toEqual({ steps: [manifest.steps[0]] });
  });
});
