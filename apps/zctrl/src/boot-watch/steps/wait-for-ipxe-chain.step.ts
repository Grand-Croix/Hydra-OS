import {
  BOOT_CODE,
  BOOT_STEP_BUDGET_MS,
  bootCodeSpec,
  TRAIL_BOOT_CODES,
  type DiscoveryFlavor,
  type KernelNetworkMode,
} from '@repo/utils';

import type { IpxeChainMarker } from '../../common/redis/boot-markers.schema';
import { credsFromContext, type SkipResult } from '../../oob/steps/power-control-context';
import type { SagaContext } from '../../saga-framework/saga.types';
import type { BootMarkerReader } from '../boot-marker-reader';
import {
  adviseBootWait,
  attributeBoot,
  attributeBootLate,
  bootExpectedSinceMs,
  BootWaitFailed,
  identityClaimed,
  iso,
  runBootWait,
  skipUnlessNetworkBooting,
  type BootWaitDeps,
} from '../boot-wait';

import { isAnsweredPxeOutcome } from './wait-for-dhcp-offer.step';

export const WAIT_FOR_IPXE_CHAIN_OPERATION = 'Wait for the boot script fetch';

export interface ChainFetched {
  chained: true;
  mac: string;
  at_ms: number;
  pending: boolean;
  kernel_network: KernelNetworkMode | null;
  flavor: DiscoveryFlavor | null;
}

export class WaitForIpxeChainStep {
  constructor(
    private readonly markers: BootMarkerReader,
    private readonly deps: BootWaitDeps,
  ) {}

  async execute(ctx: SagaContext): Promise<ChainFetched | SkipResult> {
    const skip = skipUnlessNetworkBooting(ctx);
    if (skip !== null) return skip;

    const creds = credsFromContext(ctx);
    const deviceId = String(ctx.deviceId);
    const sinceMs = await bootExpectedSinceMs(ctx, this.deps);
    const attribution = await attributeBoot(ctx, this.markers);
    let macs = attribution.macs;
    let measured = attribution.measured;
    const budgetMs = BOOT_STEP_BUDGET_MS.wait_for_ipxe_chain;

    return runBootWait(this.deps, {
      ctx,
      budgetMs,
      waitingFor: 'the boot script fetch',
      poll: async () => {
        if (!measured) {
          const late = await attributeBootLate(ctx, this.markers, creds.bmcIp, attribution.systemUuid, sinceMs);
          if (late.length > 0) {
            macs = late;
            measured = true;
          }
        }
        let gaveUp: BootWaitFailed | null = null;
        let claimed: BootWaitFailed | null = null;
        for (const mac of macs) {
          const chain = await this.markers.readChain(mac);
          if (chain !== null && chain.atMs >= sinceMs) {
            const pending = (await this.markers.readPending(mac)) !== null;
            // the hub builds a placeholder from the pending record, so an unknown machine's chain hit counts only once it exists
            if (chain.deviceId !== deviceId && !pending) {
              if (claimed === null) claimed = await this.foreignClaim(chain, mac, creds.bmcIp, attribution.systemUuid);
              continue;
            }
            if (pending) await this.markers.tiePendingToBmc(mac, creds.bmcIp);
            await this.warnIfNetworkFellBackWithoutDhcp(ctx, chain, mac, sinceMs);
            return {
              done: true,
              value: {
                chained: true,
                mac,
                at_ms: chain.atMs,
                pending,
                kernel_network: chain.kernelNetwork ?? null,
                flavor: chain.flavor ?? null,
              },
            };
          }
          const giveup = await this.markers.readGiveup(mac);
          if (giveup !== null && giveup.atMs >= sinceMs && gaveUp === null) {
            gaveUp = new BootWaitFailed(
              'ipxe_gave_up',
              {
                code: BOOT_CODE.imageDownloadFailed,
                stage: 'chain',
                detail: `iPXE on ${mac} gave up chaining after ${giveup.attempts} attempt(s) at ${iso(giveup.atMs)}`,
              },
              { chained: false, mac, attempts: giveup.attempts },
            );
          }
        }
        // a sibling nic may still chain, so one nic's claim or give-up ends the wait only after every candidate was read
        if (claimed !== null) throw claimed;
        if (gaveUp !== null) throw gaveUp;
        return { done: false };
      },
      onDeadline: async (nowMs) => {
        const window = `within ${Math.trunc((nowMs - sinceMs) / 1000)}s after power-on at ${iso(sinceMs)}`;
        throw new BootWaitFailed(
          'ipxe_no_chain',
          {
            code: TRAIL_BOOT_CODES.unevaluated,
            stage: 'chain',
            detail: measured
              ? await this.noChainDetail(macs, sinceMs, window)
              : `no boot script fetch could be attributed to BMC ${creds.bmcIp} ${window}: no host NIC MAC from Redfish and no boot carried its system UUID ${attribution.systemUuid ?? '(Redfish reports none)'}`,
          },
          { chained: false, macs },
        );
      },
    });
  }

  advise(ctx: SagaContext): Promise<ChainFetched | SkipResult | Record<string, unknown>> {
    return adviseBootWait(ctx, this.deps.logger, () => this.execute(ctx));
  }

  // after an advisory dhcp wait this also runs when no request was heard; an unreadable decision must not replace the outcome
  private async noChainDetail(macs: string[], sinceMs: number, window: string): Promise<string> {
    let unreadable = false;
    let refused: string | null = null;
    for (const mac of macs) {
      const decision = await this.markers.readDhcpDecision(mac).catch(() => undefined);
      if (decision === undefined) {
        unreadable = true;
      } else if (decision !== null && decision.atMs >= sinceMs) {
        if (isAnsweredPxeOutcome(decision.outcome)) {
          return `the zone controller answered the PXE request from ${mac} but the boot script was not fetched ${window}`;
        }
        refused ??= `the zone controller decided ${decision.outcome} for the PXE request from ${mac} at ${iso(decision.atMs)} and no boot script fetch reached the zone controller ${window}`;
      }
    }
    if (refused !== null) return refused;
    return unreadable
      ? `no boot script fetch from ${macs.join(', ')} reached the zone controller ${window}`
      : `no PXE request from ${macs.join(', ')} and no boot script fetch reached the zone controller ${window}`;
  }

  // the mac tie binds the boot to this machine, so a chain marker naming another real record is the machine served as that device
  private async foreignClaim(
    chain: IpxeChainMarker,
    mac: string,
    bmcIp: string,
    systemUuid: string | null,
  ): Promise<BootWaitFailed | null> {
    if (chain.deviceId === null) return null;
    const recorded = await this.markers.readRecordedDevice(chain.deviceId);
    if (recorded === null || recorded.placeholder) return null;
    return identityClaimed(
      recorded.deviceId,
      bmcIp,
      systemUuid,
      { mac, atMs: chain.atMs },
      { chained: true, mac, at_ms: chain.atMs, pending: false },
    );
  }

  // the hub rendered a dhcp netplan because the prefix has no gateway; without a zone controller dhcp
  // decision for this boot nothing answers it
  private async warnIfNetworkFellBackWithoutDhcp(
    ctx: SagaContext,
    chain: IpxeChainMarker,
    mac: string,
    sinceMs: number,
  ): Promise<void> {
    if (chain.kernelNetwork !== 'dhcp-fallback') return;
    const decision = await this.markers.readDhcpDecision(mac);
    if (decision !== null && decision.atMs >= sinceMs) return;
    const spec = bootCodeSpec(BOOT_CODE.liveOsNoNetwork);
    const message = `${spec.title}: the netplan for ${mac} fell back to DHCP and the zone controller served no DHCP mode on its segment (no DHCP decision since power-on at ${iso(sinceMs)}). ${spec.remedy}`;
    ctx.attachWarning?.({ code: BOOT_CODE.liveOsNoNetwork, message });
    await this.deps.logger.warning(message, { jobId: ctx.jobId });
  }
}
