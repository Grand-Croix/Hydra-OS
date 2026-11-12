import { JobType, LifecycleJobPhase } from '@repo/database';
import { SAGA_PLAN_STEP_NAME } from '@repo/utils';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_TRANSITIONS,
  assertTransition,
  canTransition,
  IllegalPhaseTransitionError,
  nextPhaseForBridge,
  SYSTEM_JOB_SAGAS,
  SYSTEM_JOB_TYPES,
  TERMINAL_PHASES,
} from '../lifecycle-state.machine';

const ALL_PHASES = Object.values(LifecycleJobPhase);
const TERMINAL = [LifecycleJobPhase.COMPLETED, LifecycleJobPhase.FAILED, LifecycleJobPhase.ABORTED];

describe('lifecycle state machine', () => {
  describe('ALLOWED_TRANSITIONS / assertTransition', () => {
    it('allows every declared forward edge and rejects everything else', () => {
      for (const from of ALL_PHASES) {
        const allowed = ALLOWED_TRANSITIONS[from];
        for (const to of ALL_PHASES) {
          const expected = allowed.includes(to);
          expect(canTransition(from, to)).toBe(expected);
          if (expected) {
            expect(() => assertTransition(from, to)).not.toThrow();
          } else {
            expect(() => assertTransition(from, to)).toThrow(IllegalPhaseTransitionError);
          }
        }
      }
    });

    it('allows DISPATCHED and RUNNING → ABORTED for an operator cancel', () => {
      expect(canTransition(LifecycleJobPhase.DISPATCHED, LifecycleJobPhase.ABORTED)).toBe(true);
      expect(canTransition(LifecycleJobPhase.RUNNING, LifecycleJobPhase.ABORTED)).toBe(true);
      expect(canTransition(LifecycleJobPhase.AWAITING_PHONE_HOME, LifecycleJobPhase.ABORTED)).toBe(false);
    });

    it('allows AUTHORIZING → DEFERRED (gate park) and DEFERRED → AUTHORIZING / ABORTED only', () => {
      expect(canTransition(LifecycleJobPhase.AUTHORIZING, LifecycleJobPhase.DEFERRED)).toBe(true);
      expect(canTransition(LifecycleJobPhase.DEFERRED, LifecycleJobPhase.AUTHORIZING)).toBe(true);
      expect(canTransition(LifecycleJobPhase.DEFERRED, LifecycleJobPhase.ABORTED)).toBe(true);
      expect(canTransition(LifecycleJobPhase.DEFERRED, LifecycleJobPhase.DISPATCHED)).toBe(false);
      expect(canTransition(LifecycleJobPhase.REQUESTED, LifecycleJobPhase.DEFERRED)).toBe(false);
    });

    it('treats terminal phases as having no outgoing edges', () => {
      for (const phase of TERMINAL) {
        expect(ALLOWED_TRANSITIONS[phase]).toEqual([]);
      }
    });

    it('pins TERMINAL_PHASES to exactly the terminal phases', () => {
      expect([...TERMINAL_PHASES].sort()).toEqual([...TERMINAL].sort());
    });

    it('rejects an unset (undefined) starting phase', () => {
      expect(canTransition(undefined, LifecycleJobPhase.AUTHORIZING)).toBe(false);
      expect(() => assertTransition(undefined, LifecycleJobPhase.AUTHORIZING)).toThrow(IllegalPhaseTransitionError);
    });

    it('carries from/to on the thrown error', () => {
      try {
        assertTransition(LifecycleJobPhase.COMPLETED, LifecycleJobPhase.RUNNING);
        expect.unreachable('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(IllegalPhaseTransitionError);
        const e = error as IllegalPhaseTransitionError;
        expect(e.from).toBe(LifecycleJobPhase.COMPLETED);
        expect(e.to).toBe(LifecycleJobPhase.RUNNING);
      }
    });
  });

  describe('nextPhaseForBridge', () => {
    it('maps a __plan__ job_failed to FAILED regardless of jobType/status', () => {
      expect(
        nextPhaseForBridge(JobType.Provision, LifecycleJobPhase.RUNNING, 'job_failed', 'whatever', SAGA_PLAN_STEP_NAME),
      ).toBe(LifecycleJobPhase.FAILED);
      expect(
        nextPhaseForBridge(JobType.Deprovision, LifecycleJobPhase.DISPATCHED, 'job_failed', '', SAGA_PLAN_STEP_NAME),
      ).toBe(LifecycleJobPhase.FAILED);
    });

    it('treats a regular-step job_failed as activity: advances pre-running phases, holds otherwise', () => {
      expect(
        nextPhaseForBridge(JobType.Provision, LifecycleJobPhase.DISPATCHED, 'job_failed', 'failed', 'deploy_os'),
      ).toBe(LifecycleJobPhase.RUNNING);
      expect(
        nextPhaseForBridge(JobType.Provision, LifecycleJobPhase.SCHEDULED, 'job_failed', 'failed', 'deploy_os'),
      ).toBe(LifecycleJobPhase.RUNNING);
      expect(
        nextPhaseForBridge(JobType.Provision, LifecycleJobPhase.RUNNING, 'job_failed', 'failed', 'deploy_os'),
      ).toBeNull();
      expect(
        nextPhaseForBridge(
          JobType.Provision,
          LifecycleJobPhase.AWAITING_PHONE_HOME,
          'job_failed',
          'failed',
          'deploy_os',
        ),
      ).toBeNull();
    });

    it('sends provision-family completion to AWAITING_PHONE_HOME', () => {
      for (const jobType of [JobType.Provision, JobType.Reprovision]) {
        expect(
          nextPhaseForBridge(jobType, LifecycleJobPhase.RUNNING, 'job_completed', 'complete', SAGA_PLAN_STEP_NAME),
        ).toBe(LifecycleJobPhase.AWAITING_PHONE_HOME);
      }
    });

    it('completes non-provision jobs directly on saga completion', () => {
      for (const jobType of [JobType.Deprovision, JobType.Reboot, JobType.PowerOn, JobType.PowerOff]) {
        expect(
          nextPhaseForBridge(jobType, LifecycleJobPhase.RUNNING, 'job_completed', 'complete', SAGA_PLAN_STEP_NAME),
        ).toBe(LifecycleJobPhase.COMPLETED);
      }
    });

    it('fails on a non-complete job_completed status', () => {
      expect(
        nextPhaseForBridge(
          JobType.Provision,
          LifecycleJobPhase.RUNNING,
          'job_completed',
          'failed',
          SAGA_PLAN_STEP_NAME,
        ),
      ).toBe(LifecycleJobPhase.FAILED);
    });

    it('moves DISPATCHED → RUNNING on the first stage_changed, then holds', () => {
      expect(
        nextPhaseForBridge(JobType.Provision, LifecycleJobPhase.DISPATCHED, 'stage_changed', 'running', 'deploy_os'),
      ).toBe(LifecycleJobPhase.RUNNING);
      expect(
        nextPhaseForBridge(JobType.Provision, LifecycleJobPhase.RUNNING, 'stage_changed', 'running', 'deploy_os'),
      ).toBeNull();
    });

    it('moves DISPATCHED → RUNNING on a job_blocked lock wait, then holds', () => {
      expect(
        nextPhaseForBridge(JobType.InventoryCollection, LifecycleJobPhase.DISPATCHED, 'job_blocked', 'blocked', 'lock_wait'),
      ).toBe(LifecycleJobPhase.RUNNING);
      expect(
        nextPhaseForBridge(JobType.InventoryCollection, LifecycleJobPhase.RUNNING, 'job_blocked', 'blocked', 'lock_wait'),
      ).toBeNull();
    });

    it('advances a rewound job (SCHEDULED/AUTHORIZING) on stage_changed — the message proves dispatch ran', () => {
      expect(
        nextPhaseForBridge(JobType.Deprovision, LifecycleJobPhase.SCHEDULED, 'stage_changed', 'running', 'deploy_os'),
      ).toBe(LifecycleJobPhase.RUNNING);
      expect(
        nextPhaseForBridge(JobType.Deprovision, LifecycleJobPhase.AUTHORIZING, 'stage_changed', 'running', 'deploy_os'),
      ).toBe(LifecycleJobPhase.RUNNING);
      expect(
        nextPhaseForBridge(JobType.Deprovision, LifecycleJobPhase.REQUESTED, 'stage_changed', 'running', 'deploy_os'),
      ).toBeNull();
    });
  });

  describe('system job types', () => {
    it('covers exactly the sagas the hub starts without an actor', () => {
      expect([...SYSTEM_JOB_TYPES].sort()).toEqual(
        [
          JobType.Benchmarks,
          JobType.InventoryCollection,
          JobType.InferenceBenchmarks,
          JobType.Enrichment,
          JobType.GpuValidation,
        ].sort(),
      );
      expect(SYSTEM_JOB_TYPES.has(JobType.Provision)).toBe(false);
      expect(SYSTEM_JOB_TYPES.has(JobType.Reboot)).toBe(false);
    });

    it('names the wire saga for each system job type', () => {
      expect(SYSTEM_JOB_SAGAS[JobType.InventoryCollection]).toBe('inventory_collection');
      expect(SYSTEM_JOB_SAGAS[JobType.Benchmarks]).toBe('benchmarks');
      expect(SYSTEM_JOB_SAGAS[JobType.Enrichment]).toBe('enrich_via_pxe');
      expect(SYSTEM_JOB_SAGAS[JobType.GpuValidation]).toBe('gpu_validation');
    });

    it.each([
      JobType.InventoryCollection,
      JobType.Benchmarks,
      JobType.InferenceBenchmarks,
      JobType.Enrichment,
      JobType.GpuValidation,
    ])(
      'completes a %s job on saga completion without a phone-home wait',
      (jobType) => {
        expect(nextPhaseForBridge(jobType, LifecycleJobPhase.RUNNING, 'job_completed', 'complete', SAGA_PLAN_STEP_NAME)).toBe(
          LifecycleJobPhase.COMPLETED,
        );
        expect(nextPhaseForBridge(jobType, LifecycleJobPhase.DISPATCHED, 'job_completed', 'complete', SAGA_PLAN_STEP_NAME)).toBe(
          LifecycleJobPhase.COMPLETED,
        );
        expect(nextPhaseForBridge(jobType, LifecycleJobPhase.RUNNING, 'job_failed', 'failed', SAGA_PLAN_STEP_NAME)).toBe(
          LifecycleJobPhase.FAILED,
        );
      },
    );
  });
});
