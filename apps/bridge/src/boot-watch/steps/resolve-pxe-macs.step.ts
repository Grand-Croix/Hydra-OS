import { isLiveOsSlug, uuidVariants } from '@repo/utils';

import type { BmcCredentials } from '../../common/bmc.types';
import { getErrorMessage } from '../../common/error-utils';
import type { EnrichLiveOsOverride } from '../../common/redis/boot-markers.schema';
import { credsFromContext } from '../../oob/steps/power-control-context';
import type { StepLoggerLike } from '../../oob/steps/power-management-service.types';
import type { SagaContext } from '../../saga-framework/saga.types';
import type { BootMarkerReader } from '../boot-marker-reader';
import { BootWaitFailed, findForeignClaim, identityClaimed } from '../boot-wait';

export const RESOLVE_PXE_MACS_OPERATION = 'Resolve the host NIC MACs to watch for';

export interface HostNicProbe {
  discover(): Promise<void>;
  findHostNicMacs(): Promise<string[]>;
  findSystemUuid(): Promise<string | null>;
  tag(): string;
}

export interface HostNicProbeFactory {
  create(jobId: string, deviceId: string, creds: BmcCredentials): HostNicProbe;
}

export type ResolvePxeMacsResult =
  | {
      measured: true;
      macs: string[];
      systemUuid: string | null;
      source: 'redfish' | 'discovery-pending';
      endpointKind: string;
      vendorTag: string;
    }
  | { measured: false; macs: []; systemUuid: string | null; reason: string };

function canonicalUuid(raw: string | null): string | null {
  return raw === null ? null : (uuidVariants(raw)[0] ?? null);
}

export const ENRICH_LIVE_OS_TTL_S = 60 * 60;

export interface LiveOsOverrideWriter {
  write(mac: string, override: EnrichLiveOsOverride): Promise<void>;
  clear(mac: string): Promise<void>;
}

export const NULL_LIVE_OS_OVERRIDE_WRITER: LiveOsOverrideWriter = { write: async () => {}, clear: async () => {} };

// fails only when the hub records the machine as another device; an unmodeled vendor or a failed read leaves the
// waits in unattributed mode instead of ending the enrich
export class ResolvePxeMacsStep {
  constructor(
    private readonly redfish: HostNicProbeFactory,
    private readonly markers: BootMarkerReader,
    private readonly logger: StepLoggerLike,
    private readonly liveOsOverride: LiveOsOverrideWriter,
  ) {}

  async execute(ctx: SagaContext): Promise<ResolvePxeMacsResult> {
    const creds = credsFromContext(ctx);
    const { jobId } = ctx;
    let vendorTag = '';
    let systemUuid: string | null = null;
    let reason: string;
    try {
      const probe = this.redfish.create(jobId, String(ctx.deviceId), creds);
      await probe.discover();
      vendorTag = probe.tag();
      systemUuid = canonicalUuid(await probe.findSystemUuid());
      const claimedBy = await this.foreignClaim(ctx, systemUuid);
      if (claimedBy !== null) throw identityClaimed(claimedBy, creds.bmcIp, systemUuid, null, {});
      const macs = await probe.findHostNicMacs();
      if (macs.length > 0) {
        await this.logger.info(`Redfish (${vendorTag}) lists host NIC MACs ${macs.join(', ')}`, { jobId });
        return this.measured(ctx, {
          measured: true,
          macs,
          systemUuid,
          source: 'redfish',
          endpointKind: 'systems',
          vendorTag,
        });
      }
      reason = `Redfish (${vendorTag}) lists no host NIC MAC`;
    } catch (error) {
      if (error instanceof BootWaitFailed) throw error;
      reason = `the Redfish host NIC walk failed: ${getErrorMessage(error)}`;
    }

    const identities = `BMC ${creds.bmcIp}${systemUuid === null ? '' : ` or system UUID ${systemUuid}`}`;
    await this.logger.warning(`${reason}; looking for an earlier boot that named ${identities}`, { jobId });
    try {
      const macs = await this.findPendingMacs(creds.bmcIp, systemUuid);
      if (macs.length > 0) {
        return this.measured(ctx, {
          measured: true,
          macs,
          systemUuid,
          source: 'discovery-pending',
          endpointKind: 'none',
          vendorTag,
        });
      }
    } catch (error) {
      return {
        measured: false,
        macs: [],
        systemUuid,
        reason: `${reason}; discovery:pending could not be read (${getErrorMessage(error)})`,
      };
    }
    return {
      measured: false,
      macs: [],
      systemUuid,
      reason: `${reason}; no discovery:pending record names ${identities}`,
    };
  }

  private async measured(
    ctx: SagaContext,
    result: Extract<ResolvePxeMacsResult, { measured: true }>,
  ): Promise<ResolvePxeMacsResult> {
    const liveOs = ctx.payload['live_os'];
    for (const mac of result.macs) {
      try {
        // an enrich without a live OS clears the key, so an older enrich's choice cannot reach this run's boot
        if (isLiveOsSlug(liveOs)) await this.liveOsOverride.write(mac, { liveOs, planId: ctx.planId });
        else await this.liveOsOverride.clear(mac);
      } catch (error) {
        await this.logger.warning(`the enrich live OS for ${mac} could not be recorded: ${getErrorMessage(error)}`, {
          jobId: ctx.jobId,
        });
      }
    }
    return result;
  }

  // a failed claim read never ends the enrich; the waits check again once the boot is visible
  private async foreignClaim(ctx: SagaContext, systemUuid: string | null): Promise<string | null> {
    try {
      return await findForeignClaim(ctx, this.markers, systemUuid);
    } catch (error) {
      await this.logger.warning(
        `the device record for system UUID ${systemUuid} could not be read: ${getErrorMessage(error)}`,
        { jobId: ctx.jobId },
      );
      return null;
    }
  }

  private async findPendingMacs(bmcIp: string, systemUuid: string | null): Promise<string[]> {
    const macs = await this.markers.findPendingMacsForBmc(bmcIp);
    if (systemUuid === null) return macs;
    for (const mac of await this.markers.findPendingMacsForSystemUuid(systemUuid, 0)) {
      if (!macs.includes(mac)) macs.push(mac);
    }
    return macs;
  }
}
