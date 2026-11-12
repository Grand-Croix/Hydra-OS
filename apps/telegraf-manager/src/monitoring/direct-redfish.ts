import {
  BMC_CRED_TTL_MS,
  classifyRedfishStatus,
  isTlsCertVerificationError,
  redfishTlsVerificationFailureHint,
  type MonitoringTierTracker,
} from '@repo/monitoring-common';
import { isRecord } from '@repo/utils';
import { Agent, fetch, type Dispatcher } from 'undici';

import type { BmcCredentials, BridgeProxyClient } from '../bridge/bridge-proxy.client';
import { logDebug, logWarning } from '../logger';

import type { RedfishProbeClient } from './device-sensors/device-sensors.types';

// a backstop at the probe timeout setting's ceiling; the per-probe deadline the zone or env sets is what governs
const REQUEST_TIMEOUT_MS = 120_000;

// off by default since bmc certs are self-signed; REDFISH_TLS_VERIFY=true keeps the bridge's switch for a ca-trusted fleet
export function buildBmcDispatcher(tlsVerify: boolean): Dispatcher {
  return new Agent({ connect: { rejectUnauthorized: tlsVerify } });
}

export class BmcCredentialCache {
  private readonly entries = new Map<string, { creds: Promise<BmcCredentials | null>; expiresAt: number }>();

  constructor(
    private readonly proxy: Pick<BridgeProxyClient, 'bmcCredentials'>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get(deviceId: string): Promise<BmcCredentials | null> {
    const entry = this.entries.get(deviceId);
    if (entry !== undefined && entry.expiresAt > this.now()) return entry.creds;
    return this.load(deviceId, false);
  }

  refresh(deviceId: string): Promise<BmcCredentials | null> {
    return this.load(deviceId, true);
  }

  // the promise is cached so a scrape's parallel probes share one bridge lookup; misses are not kept.
  private load(deviceId: string, refresh: boolean): Promise<BmcCredentials | null> {
    const now = this.now();
    // a departed device is never read again, so expiry must evict or its secret stays resident
    for (const [id, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(id);
    const creds = this.proxy.bmcCredentials(deviceId, refresh);
    this.entries.set(deviceId, { creds, expiresAt: now + BMC_CRED_TTL_MS });
    void creds.then((resolved) => {
      if (resolved === null && this.entries.get(deviceId)?.creds === creds) this.entries.delete(deviceId);
    });
    return creds;
  }
}

interface BmcResponse {
  readonly status: number;
  readonly json: unknown;
}

export class DirectRedfishProbeClient implements RedfishProbeClient {
  authRejected = false;

  constructor(
    private readonly creds: BmcCredentialCache,
    private readonly tiers: MonitoringTierTracker,
    // required, so no client can fall back to unverified tls behind REDFISH_TLS_VERIFY=true
    private readonly dispatcher: Dispatcher,
  ) {}

  resetAuth(): void {
    this.authRejected = false;
  }

  // callers thread the device id as jobId; the BMC address and creds come from the cache instead.
  async get(
    _bmcIp: string,
    path: string,
    opts: { username: string; password: string; jobId?: string; signal?: AbortSignal },
  ): Promise<Record<string, unknown> | null> {
    const deviceId = opts.jobId ?? '';
    let creds = await this.creds.get(deviceId);
    if (creds === null) return null;
    let res = await this.request(creds, path, opts.signal);
    if (res !== null && classifyRedfishStatus(res.status) === 'auth_reject') {
      creds = await this.creds.refresh(deviceId);
      if (creds === null) return null;
      res = await this.request(creds, path, opts.signal);
    }

    if (res === null) {
      // our own scrape deadline firing says nothing about the BMC.
      if (opts.signal?.aborted !== true) this.tiers.record(deviceId, 'unreachable', Date.now());
      return null;
    }
    const outcome = classifyRedfishStatus(res.status);
    this.tiers.record(deviceId, outcome, Date.now());
    // sticky until resetAuth(): one rejection condemns the scrape.
    if (outcome === 'auth_reject') this.authRejected = true;
    if (res.status < 200 || res.status >= 300) return null;
    if (!isRecord(res.json) || Object.keys(res.json).length === 0) return null;
    return res.json;
  }

  private async request(creds: BmcCredentials, path: string, signal?: AbortSignal): Promise<BmcResponse | null> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`https://${creds.bmcIp}${path}`, {
        headers: {
          accept: 'application/json',
          authorization: `Basic ${Buffer.from(`${creds.username}:${creds.password}`, 'utf8').toString('base64')}`,
        },
        dispatcher: this.dispatcher,
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json };
    } catch (error) {
      // the bridge relay used to log these; without it a dead bmc and a tls or dns failure look the same
      if (isTlsCertVerificationError(error)) {
        logWarning(`redfish ${path}: ${redfishTlsVerificationFailureHint(creds.bmcIp)}`, {
          appClassName: 'DirectRedfishProbeClient',
        });
      } else {
        logDebug(
          `redfish ${path} on ${creds.bmcIp} failed: ${error instanceof Error ? error.message : String(error)}`,
          {
            appClassName: 'DirectRedfishProbeClient',
          },
        );
      }
      return null;
    }
  }
}
