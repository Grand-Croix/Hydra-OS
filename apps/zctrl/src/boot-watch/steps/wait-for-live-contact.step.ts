import { BOOT_CODE, BOOT_STEP_BUDGET_MS } from '@repo/utils';

import { ShutdownRequested } from '../../common/async/shutdown-signal';
import { getErrorMessage } from '../../common/error-utils';
import { formatLiveCause, type LiveCause } from '../../hydraos-live/hydraos-live-readiness.service';
import {
  decideLiveCause,
  type LiveCauseTarget,
  type LiveEvidence,
  type LiveEvidenceMemo,
} from '../../hydraos-live/live-cause.diagnostic';
import { PlanCancelled } from '../../saga-framework/saga-runner.service';
import type { SagaContext } from '../../saga-framework/saga.types';
import type { BootMarkerReader } from '../boot-marker-reader';
import {
  attributeBoot,
  bootExpectedSinceMs,
  chainedBootMac,
  runBootWait,
  type BootWaitDeps,
  type PollResult,
} from '../boot-wait';

export const WAIT_FOR_LIVE_CONTACT_OPERATION = 'Wait for the live OS to reach the zone controller';

export type LiveContactResult =
  | { contacted: true; mac: string | null; via: 'health' | 'iso' | 'session'; at_ms: number }
  | { contacted: false; outcome: 'live_no_contact'; reason: LiveCause };

// warn-only: the identity facts are real, and the warning names what commission would otherwise hit much later
export class WaitForLiveContactStep {
  constructor(
    private readonly markers: BootMarkerReader,
    private readonly deps: BootWaitDeps,
  ) {}

  async execute(ctx: SagaContext): Promise<LiveContactResult> {
    const target: LiveCauseTarget = { deviceId: String(ctx.deviceId), planId: ctx.planId };
    try {
      const sinceMs = await bootExpectedSinceMs(ctx, this.deps);
      const chained = chainedBootMac(ctx);
      const macs = chained === null ? (await attributeBoot(ctx, this.markers)).macs : [chained];
      const [head, ...tail] = macs;
      // with no attributed mac the evidence reader locates the chain marker that names this device
      // one memo per candidate for this wait, so that scan runs once and not once per poll
      const memos: [LiveEvidenceMemo, ...LiveEvidenceMemo[]] =
        head === undefined ? [{ mac: null }] : [{ mac: head }, ...tail.map((mac) => ({ mac }))];
      return await runBootWait<LiveContactResult>(this.deps, {
        ctx,
        budgetMs: BOOT_STEP_BUDGET_MS.wait_for_live_contact,
        waitingFor: 'the live OS to reach the zone controller',
        poll: async (): Promise<PollResult<LiveContactResult>> => {
          for (const memo of memos) {
            const evidence = await this.markers.readLiveEvidence(target, sinceMs, memo);
            if (evidence.contact !== null) {
              return {
                done: true,
                value: { contacted: true, mac: evidence.mac, via: 'health', at_ms: evidence.contact.atMs },
              };
            }
            if (evidence.iso !== null) {
              return {
                done: true,
                value: { contacted: true, mac: evidence.mac, via: 'iso', at_ms: evidence.iso.atMs },
              };
            }
            if (evidence.session !== null) {
              return {
                done: true,
                value: { contacted: true, mac: evidence.mac, via: 'session', at_ms: evidence.session.atMs },
              };
            }
          }
          return { done: false };
        },
        onDeadline: async (nowMs) => {
          const evidence = await this.evidenceWithChain(target, sinceMs, memos);
          return this.noContact(ctx, decideLiveCause(evidence, { sinceMs, nowMs }));
        },
      });
    } catch (error) {
      if (error instanceof PlanCancelled || error instanceof ShutdownRequested) throw error;
      return this.noContact(ctx, {
        code: BOOT_CODE.unevaluated,
        stage: null,
        detail: `the boot markers could not be read (${getErrorMessage(error)})`,
      });
    }
  }

  private async evidenceWithChain(
    target: LiveCauseTarget,
    sinceMs: number,
    memos: [LiveEvidenceMemo, ...LiveEvidenceMemo[]],
  ): Promise<LiveEvidence> {
    const [head, ...rest] = memos;
    const first = await this.markers.readLiveEvidence(target, sinceMs, head);
    if (first.chain !== null) return first;
    for (const memo of rest) {
      const evidence = await this.markers.readLiveEvidence(target, sinceMs, memo);
      if (evidence.chain !== null) return evidence;
    }
    return first;
  }

  private async noContact(ctx: SagaContext, reason: LiveCause): Promise<LiveContactResult> {
    const message = formatLiveCause(reason);
    ctx.attachWarning?.({ code: reason.code, message });
    await this.deps.logger.warning(`The live OS did not reach the zone controller: ${message}`, { jobId: ctx.jobId });
    return { contacted: false, outcome: 'live_no_contact', reason };
  }
}
