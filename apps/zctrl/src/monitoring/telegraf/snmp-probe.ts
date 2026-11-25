import * as snmp from 'net-snmp';

import type { DeviceSnmpCredentials, MonitoringOutcome, SnmpV3Credentials } from '@repo/monitoring-common';

import { getErrorMessage } from '../../common/error-utils';
import type { SnmpParams } from '../../snmp/auth';
import { SnmpError, type SnmpClient } from '../../snmp/client';
import type { Varbind } from '../../snmp/varbind';

import type { TelegrafConfigWriterLogger } from './telegraf-config-writer.types';

const APP_CLASS_NAME = 'snmp-probe';
const SYS_OBJECT_ID = '1.3.6.1.2.1.1.2.0';
// how an snmp v2c agent answers for an oid it does not serve
const ABSENT_TYPES: ReadonlySet<string> = new Set(['NoSuchObject', 'NoSuchInstance', 'EndOfMibView']);

export interface SnmpProbeTarget {
  readonly deviceId: string;
  readonly ip: string;
  readonly snmp: DeviceSnmpCredentials | null;
  // pdus without a secret poll with the shared community; switches have no shared community
  readonly sharedCommunity: boolean;
  // a pdu no profile is known for yet, which is also asked which vendor's tree it serves
  readonly unidentified?: boolean;
}

export interface OutcomeRecorder {
  record(deviceId: string, outcome: MonitoringOutcome, now: number): void;
}

export function snmpV3Params(creds: SnmpV3Credentials): SnmpParams {
  return {
    version: '3',
    username: creds.user,
    security_level: creds.privProtocol === undefined ? 'authNoPriv' : 'authPriv',
    auth_protocol: creds.authProtocol,
    auth_passphrase: creds.authPass,
    priv_protocol: creds.privProtocol,
    priv_passphrase: creds.privPass,
  };
}

// a usm report (unknown user, wrong digest, unsupported level) or an undecryptable reply means the
// agent answered and refused the credentials; anything else is treated as the agent not answering
function isUsmRejection(error: unknown): boolean {
  const cause = error instanceof SnmpError ? error.cause : error;
  if (!(cause instanceof Error) || !('code' in cause)) return false;
  return (
    cause.code === snmp.ResponseInvalidCode.EAuthFailure || cause.code === snmp.ResponseInvalidCode.ECouldNotDecrypt
  );
}

// telegraf polls SNMP natively and reports no outcome, so this sysObjectID GET is what feeds the tier tracker
export class SnmpProbe {
  private readonly probedAt = new Map<string, number>();
  private readonly warnedV2cOnly = new Set<string>();
  // an oid under the vendor's tree per device: its sysObjectID, or the detect oid it answered when that is generic
  private readonly vendorOids = new Map<string, string>();
  private running = false;

  constructor(
    private readonly client: Pick<SnmpClient, 'get'>,
    private readonly sharedCommunity: string | null,
    private readonly outcomes: OutcomeRecorder,
    private readonly logger: TelegrafConfigWriterLogger,
    private readonly jobId: string,
    // one scalar per pdu profile that only that vendor's agent answers
    private readonly detectOids: readonly string[] = [],
  ) {}

  // fire-and-forget from the publisher tick, which picks the resulting tier up on a later tick
  schedule(targets: readonly SnmpProbeTarget[], now: number, everyMs: number): void {
    const current = new Set(targets.map((target) => target.deviceId));
    for (const id of [...this.probedAt.keys()]) if (!current.has(id)) this.probedAt.delete(id);
    for (const id of [...this.warnedV2cOnly]) if (!current.has(id)) this.warnedV2cOnly.delete(id);
    for (const id of [...this.vendorOids.keys()]) if (!current.has(id)) this.vendorOids.delete(id);
    if (this.running) return;

    // a dead device is suspended after suspendAfter like outcomes (default 3), so this interval sets how fast that happens
    const due = targets.filter((target) => now - (this.probedAt.get(target.deviceId) ?? 0) >= everyMs);
    if (due.length === 0) return;
    for (const target of due) this.probedAt.set(target.deviceId, now);
    this.running = true;
    void this.probeAll(due).finally(() => {
      this.running = false;
    });
  }

  vendorOidOf(deviceId: string): string | undefined {
    return this.vendorOids.get(deviceId);
  }

  async probeAll(targets: readonly SnmpProbeTarget[]): Promise<void> {
    await Promise.all(
      targets.map(async (target) => {
        const outcome = await this.outcomeFor(target);
        if (outcome !== null) this.outcomes.record(target.deviceId, outcome, Date.now());
      }),
    );
  }

  private async outcomeFor(target: SnmpProbeTarget): Promise<MonitoringOutcome | null> {
    const shared = target.sharedCommunity ? this.sharedCommunity : null;
    if (target.snmp === null) {
      if (shared === null) return null;
      return (await this.answersV2c(target, shared)) ? 'success' : 'unreachable';
    }
    if (target.snmp.version === '2c') {
      return (await this.answersV2c(target, target.snmp.community)) ? 'success' : 'unreachable';
    }
    try {
      const params = snmpV3Params(target.snmp.v3);
      await this.identify(target, params, await this.client.get(target.ip, 161, [SYS_OBJECT_ID], params));
      this.warnedV2cOnly.delete(target.deviceId);
      return 'success';
    } catch (error) {
      if (isUsmRejection(error)) return 'auth_reject';
      if (shared !== null && (await this.answersV2c(target, shared))) {
        if (!this.warnedV2cOnly.has(target.deviceId)) {
          this.warnedV2cOnly.add(target.deviceId);
          await this.logger.warning(
            `device ${target.deviceId} answers SNMP v2c but not v3; enable v3 on it or replace its SNMP secret`,
            { appClassName: APP_CLASS_NAME, jobId: this.jobId },
          );
        }
        return 'auth_reject';
      }
      await this.logger.info(`device ${target.deviceId} SNMP v3 probe failed: ${getErrorMessage(error)}`, {
        appClassName: APP_CLASS_NAME,
        jobId: this.jobId,
      });
      return 'unreachable';
    }
  }

  // a stock net-snmp agent reports a generic sysObjectID, so an unidentified pdu is asked for every detect oid
  // in one request; one a detect oid named is asked again each probe, so a unit swapped in place is re-read
  private async identify(target: SnmpProbeTarget, params: SnmpParams, sysObjectId: readonly Varbind[]): Promise<void> {
    const detected = this.detectOids.includes(this.vendorOids.get(target.deviceId) ?? '');
    let oid = sysObjectId[0]?.value;
    if ((target.unidentified || detected) && this.detectOids.length > 0) {
      try {
        const answers = await this.client.get(target.ip, 161, [...this.detectOids], params);
        oid = answers.find((varbind) => !ABSENT_TYPES.has(varbind.type))?.oid ?? oid;
      } catch {
        // the device just answered its sysObjectID, so this is not an outage; the next probe asks again
        if (detected) return;
      }
    }
    if (typeof oid === 'string' && oid !== '') this.vendorOids.set(target.deviceId, oid);
  }

  private async answersV2c(target: SnmpProbeTarget, community: string): Promise<boolean> {
    try {
      const params: SnmpParams = { version: '2c', community };
      await this.identify(target, params, await this.client.get(target.ip, 161, [SYS_OBJECT_ID], params));
      return true;
    } catch {
      return false;
    }
  }
}

// what the resolver needs of the probe; a caller that only schedules gets no probed-vendor fallback
export type SnmpProbePort = Pick<SnmpProbe, 'schedule'> & Partial<Pick<SnmpProbe, 'vendorOidOf'>>;
