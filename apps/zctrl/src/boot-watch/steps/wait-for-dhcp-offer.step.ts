import {
  BOOT_STEP_BUDGET_MS,
  TRAIL_BOOT_CODES,
  trailFindings,
  type BootFinding,
  type TrailPxeOutcome,
} from '@repo/utils';

import type { BmcCredentials } from '../../common/bmc.types';
import { getErrorMessage } from '../../common/error-utils';
import { credsFromContext, type SkipResult } from '../../oob/steps/power-control-context';
import type { PowerManagementServiceLike } from '../../oob/steps/power-management-service.types';
import type { SagaContext } from '../../saga-framework/saga.types';
import type { BootMarkerReader, DhcpDecision } from '../boot-marker-reader';
import {
  adviseBootWait,
  attributeBoot,
  attributeBootLate,
  bootExpectedSinceMs,
  BootWaitFailed,
  findForeignClaim,
  identityClaimed,
  iso,
  runBootWait,
  skipUnlessNetworkBooting,
  type BootWaitDeps,
  type BootWaitOutcome,
} from '../boot-wait';

export const WAIT_FOR_DHCP_OFFER_OPERATION = 'Wait for a DHCP request';

const POWER_PROBE_INTERVAL_MS = 30_000;

// outcome names by zone controller decision; the codes and messages come from the shared trail findings
const DECIDED_OUTCOME: Record<TrailPxeOutcome, BootWaitOutcome | null> = {
  offered: null,
  leased: null,
  unrecognized: null,
  'refused-allowlist': 'pxe_refused',
  'no-subnet': 'pxe_no_subnet',
  'leased-no-boot': 'pxe_no_boot_file',
  'no-address': 'pxe_no_address',
  nak: 'pxe_nak',
};

export function isAnsweredPxeOutcome(outcome: TrailPxeOutcome): boolean {
  return DECIDED_OUTCOME[outcome] === null;
}

export interface DhcpHeard {
  heard: true;
  mac: string;
  at_ms: number;
  outcome: TrailPxeOutcome | null;
  mode: DhcpDecision['mode'];
}

export type PowerStateProbe = Pick<PowerManagementServiceLike, 'powerStatus'>;

export interface PowerStateProbeFactory {
  create(jobId: string): Promise<PowerStateProbe>;
}

export class WaitForDhcpOfferStep {
  constructor(
    private readonly markers: BootMarkerReader,
    private readonly power: PowerStateProbeFactory | null,
    private readonly deps: BootWaitDeps,
  ) {}

  async execute(ctx: SagaContext): Promise<DhcpHeard | SkipResult> {
    const skip = skipUnlessNetworkBooting(ctx);
    if (skip !== null) return skip;

    const creds = credsFromContext(ctx);
    const sinceMs = await bootExpectedSinceMs(ctx, this.deps);
    const attribution = await attributeBoot(ctx, this.markers);
    let macs = attribution.macs;
    let measured = attribution.measured;
    const { systemUuid } = attribution;
    const probeMs = this.deps.timing.powerProbeIntervalMs ?? POWER_PROBE_INTERVAL_MS;
    let power: PowerStateProbe | null = null;
    let lastProbeMs = Number.NEGATIVE_INFINITY;

    await this.deps.logger.info(
      measured
        ? `Waiting for a DHCP request from ${macs.join(', ')} since power-on at ${iso(sinceMs)}`
        : `Waiting for a DHCP request the zone controller can attribute to BMC ${creds.bmcIp} since power-on at ${iso(sinceMs)}`,
      { jobId: ctx.jobId },
    );

    return runBootWait(this.deps, {
      ctx,
      budgetMs: BOOT_STEP_BUDGET_MS.wait_for_dhcp_offer,
      waitingFor: 'a DHCP request',
      poll: async (nowMs) => {
        if (!measured) {
          const late = await attributeBootLate(ctx, this.markers, creds.bmcIp, systemUuid, sinceMs);
          if (late.length > 0) {
            macs = late;
            measured = true;
          }
        }
        // before the mac loop, because a chain hit for a measured mac completes the wait whichever device it was served as
        const claimedBy = await findForeignClaim(ctx, this.markers, systemUuid);
        if (claimedBy !== null) {
          const boot = (await this.markers.findBootsSince(sinceMs)).find((seen) => seen.marker.deviceId === claimedBy);
          if (boot !== undefined) {
            const atMs = boot.marker.atMs;
            throw identityClaimed(
              claimedBy,
              creds.bmcIp,
              systemUuid,
              { mac: boot.mac, atMs },
              { heard: true, mac: boot.mac, at_ms: atMs },
            );
          }
        }
        let failure: BootWaitFailed | null = null;
        for (const mac of macs) {
          const decision = await this.markers.readDhcpDecision(mac);
          if (decision !== null && decision.atMs >= sinceMs) {
            const [finding] = trailFindings(
              { pxe: decision, chainReached: false, chainAtMs: null, readError: null },
              mac,
              { bootExpectedSinceMs: sinceMs, graceMs: 0, nowMs },
            );
            if (finding === undefined) {
              return {
                done: true,
                value: { heard: true, mac, at_ms: decision.atMs, outcome: decision.outcome, mode: decision.mode },
              };
            }
            if (failure === null) failure = decided(finding, decision, mac);
          }
          // a chain hit proves the DHCP stage passed even when a server the zone controller does not run answered it
          const chain = await this.markers.readChain(mac);
          if (chain !== null && chain.atMs >= sinceMs) {
            return { done: true, value: { heard: true, mac, at_ms: chain.atMs, outcome: null, mode: null } };
          }
        }
        // a sibling nic may still succeed, so one nic's decided failure ends the wait only after every candidate was read
        if (failure !== null) throw failure;
        if (this.power !== null && nowMs - lastProbeMs >= probeMs) {
          lastProbeMs = nowMs;
          if (power === null) power = await this.power.create(ctx.jobId);
          await this.throwIfPoweredOff(ctx, power, creds, nowMs);
        }
        return { done: false };
      },
      onDeadline: async (nowMs) => {
        if (measured) {
          const [silent] = trailFindings(
            { pxe: null, chainReached: false, chainAtMs: null, readError: null },
            macs.join(', '),
            { bootExpectedSinceMs: sinceMs, graceMs: 0, nowMs },
          );
          throw new BootWaitFailed(
            'pxe_silent',
            {
              code: silent?.code ?? TRAIL_BOOT_CODES.silent,
              stage: 'chain',
              detail: silent?.message ?? `No PXE request from ${macs.join(', ')} has reached the zone controller.`,
            },
            { heard: false, macs },
          );
        }
        const zoneMacs = await this.markers.findDhcpMacsSince(sinceMs);
        const uuid = systemUuid ?? '(Redfish reports none)';
        const hint = await this.foreignBootHint(zoneMacs, sinceMs, String(ctx.deviceId));
        throw new BootWaitFailed(
          'pxe_unattributed',
          {
            code: TRAIL_BOOT_CODES.unevaluated,
            stage: 'chain',
            detail: `the zone controller could not attribute a PXE request to BMC ${creds.bmcIp}: no host NIC MAC from Redfish and no boot since power-on carried its system UUID ${uuid}; ${zoneMacs.length} MAC(s) sent PXE requests since power-on at ${iso(sinceMs)}${hint}`,
          },
          { heard: false, macs: [], zone_requests: zoneMacs.length },
        );
      },
    });
  }

  advise(ctx: SagaContext): Promise<DhcpHeard | SkipResult | Record<string, unknown>> {
    return adviseBootWait(ctx, this.deps.logger, () => this.execute(ctx));
  }

  // a lone boot the zone controller served as another real device is most likely this machine booted as its
  // stale record; two or more boots in the window stay unattributed
  private async foreignBootHint(zoneMacs: string[], sinceMs: number, deviceId: string): Promise<string> {
    const [mac] = zoneMacs;
    if (mac === undefined || zoneMacs.length !== 1) return '';
    const chain = await this.markers.readChain(mac);
    if (chain === null || chain.atMs < sinceMs || chain.deviceId === null || chain.deviceId === deviceId) return '';
    const recorded = await this.markers.readRecordedDevice(chain.deviceId);
    if (recorded === null || recorded.placeholder) return '';
    return `; the one PXE request in the window came from ${mac}, which the zone controller resolved to device ${recorded.deviceId}`;
  }

  // a flaky BMC read must not end the wait; only a definite off state does
  private async throwIfPoweredOff(
    ctx: SagaContext,
    power: PowerStateProbe,
    creds: BmcCredentials,
    nowMs: number,
  ): Promise<void> {
    let state: string;
    try {
      state = await power.powerStatus(creds);
    } catch (error) {
      await this.deps.logger.warning(`Power probe failed during ${ctx.stepName}: ${getErrorMessage(error)}`, {
        jobId: ctx.jobId,
      });
      return;
    }
    if (state !== 'off') return;
    throw new BootWaitFailed(
      'machine_powered_off',
      {
        code: TRAIL_BOOT_CODES.silent,
        stage: 'chain',
        detail: `the BMC at ${creds.bmcIp} reports the machine powered off at ${iso(nowMs)}, so no PXE request can reach the zone controller`,
      },
      { heard: false, power_state: state },
    );
  }
}

function decided(finding: BootFinding, decision: DhcpDecision, mac: string): BootWaitFailed {
  return new BootWaitFailed(
    DECIDED_OUTCOME[decision.outcome] ?? 'pxe_decided',
    { code: finding.code, stage: 'chain', detail: finding.message },
    { heard: true, mac, at_ms: decision.atMs, decision: decision.outcome, mode: decision.mode },
  );
}
