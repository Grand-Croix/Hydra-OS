import {
  BRIDGE_CREDENTIALS_TOKEN_HEADER,
  bmcCredentialsResponseSchema,
  snmpCredentialsResponseSchema,
} from '@repo/monitoring-common';
import { isRecord } from '@repo/utils';
import { fetch } from 'undici';

import { logWarning } from '../logger';

export interface ProxyResponse {
  readonly status: number;
  readonly json: unknown;
}

export type ProxyTransport = (path: string, payload: unknown, signal?: AbortSignal) => Promise<ProxyResponse>;

const DEFAULT_TIMEOUT_MS = 60_000;

export interface SnmpPassphrases {
  authPass: string;
  privPass: string | null;
}

export interface BmcCredentials {
  readonly bmcIp: string;
  readonly username: string;
  readonly password: string;
}

// every request carries the shared token; the zone controller's credential routes refuse a caller without it
export function undiciTransport(
  zctrlApiUrl: string,
  credentialsToken: string | undefined,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): ProxyTransport {
  const base = zctrlApiUrl.replace(/\/+$/, '');
  const headers = {
    'content-type': 'application/json',
    ...(credentialsToken ? { [BRIDGE_CREDENTIALS_TOKEN_HEADER]: credentialsToken } : {}),
  };
  return async (path, payload, signal) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    return { status: res.status, json };
  };
}

// credentials keyed by device_id: the zone controller holds the sealed BMC and SNMP secrets.
export class ZctrlProxyClient {
  private warnedRefused = false;
  private warnedMissingRoute = false;

  constructor(private readonly transport: ProxyTransport) {}

  // refresh makes the zone controller drop its cached copy, so a rotated secret is re-read from the hub.
  async bmcCredentials(deviceId: string, refresh: boolean): Promise<BmcCredentials | null> {
    const res = await this.post('/api/monitoring/bmc/credentials', { device_id: deviceId, refresh });
    if (res?.status === 403 && !this.warnedRefused) {
      this.warnedRefused = true;
      logWarning(
        'zone controller refused the bmc credentials request; BRIDGE_CREDENTIALS_TOKEN must match on both tasks',
        {
          appClassName: 'ZctrlProxyClient',
        },
      );
    }
    // nest's unknown-route 404 carries `message`; the zone controller's own no-creds 404 carries only `error`
    if (res?.status === 404 && isRecord(res.json) && 'message' in res.json && !this.warnedMissingRoute) {
      this.warnedMissingRoute = true;
      logWarning('the zone controller has no /api/monitoring/bmc/credentials route; upgrade it to read redfish', {
        appClassName: 'ZctrlProxyClient',
      });
    }
    if (res === null || res.status !== 200) return null;

    const parsed = bmcCredentialsResponseSchema.safeParse(res.json);
    if (!parsed.success) return null;
    return { bmcIp: parsed.data.bmc_ip, username: parsed.data.username, password: parsed.data.password };
  }

  async snmpCredentials(deviceId: string): Promise<SnmpPassphrases | null> {
    const res = await this.post('/api/monitoring/snmp/credentials', { device_id: deviceId });
    if (res === null || res.status !== 200) return null;

    const parsed = snmpCredentialsResponseSchema.safeParse(res.json);
    if (!parsed.success) return null;
    return { authPass: parsed.data.auth_pass, privPass: parsed.data.priv_pass };
  }

  private async post(path: string, payload: unknown, signal?: AbortSignal): Promise<ProxyResponse | null> {
    try {
      return await this.transport(path, payload, signal);
    } catch {
      return null;
    }
  }
}
