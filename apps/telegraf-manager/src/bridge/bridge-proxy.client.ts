import { fetch } from 'undici';

import { ipmiMetricsResponseSchema, redfishMetricsResponseSchema } from './bridge-proxy.schema';

export interface ProxyResponse {
  readonly status: number;
  readonly json: unknown;
}

export type ProxyTransport = (path: string, payload: unknown, signal?: AbortSignal) => Promise<ProxyResponse>;

const DEFAULT_TIMEOUT_MS = 60_000;
const AUTH_REJECTED_STATUSES = new Set<number>([401, 403]);

export interface RedfishGetResult {
  readonly body: Record<string, unknown> | null;
  // the BMC rejected the credentials the bridge used, after its own refresh-and-retry.
  readonly authRejected: boolean;
}

const NO_BODY: RedfishGetResult = { body: null, authRejected: false };

export function undiciTransport(bridgeApiUrl: string, timeoutMs: number = DEFAULT_TIMEOUT_MS): ProxyTransport {
  const base = bridgeApiUrl.replace(/\/+$/, '');
  return async (path, payload, signal) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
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

// Device access keyed by device_id: the bridge decrypts BMC credentials and owns the 401/403 retry
// on the far side, so decrypted secrets and cred handling never reach this process.
export class BridgeProxyClient {
  constructor(private readonly transport: ProxyTransport) {}

  async redfishGet(
    deviceId: string,
    endpoint: string,
    jobId?: string,
    signal?: AbortSignal,
  ): Promise<RedfishGetResult> {
    const res = await this.post(
      '/api/monitoring/redfish/metrics',
      {
        device_id: deviceId,
        endpoint,
        method: 'GET',
        job_id: jobId ?? deviceId,
      },
      signal,
    );
    if (res === null) return NO_BODY;

    // the bridge replies with the BMC's own status, so a 401/403 here is a post-retry rejection.
    const authRejected = AUTH_REJECTED_STATUSES.has(res.status);
    if (res.status < 200 || res.status >= 300) return { body: null, authRejected };

    const parsed = redfishMetricsResponseSchema.safeParse(res.json);
    if (!parsed.success) return NO_BODY;

    // Match the bridge probe's null-on-non-body semantics so moved profiler/collector logic is unchanged.
    const body = parsed.data;
    if (Object.keys(body).length === 0) return NO_BODY;
    if ('error' in body || 'xml' in body || 'unknown' in body) return NO_BODY;
    return { body, authRejected: false };
  }

  async ipmiCommand(deviceId: string, command: string[], jobId?: string): Promise<string | null> {
    const res = await this.post('/api/monitoring/ipmi/metrics', {
      device_id: deviceId,
      command,
      job_id: jobId ?? deviceId,
    });
    if (res === null || res.status < 200 || res.status >= 300) return null;

    const parsed = ipmiMetricsResponseSchema.safeParse(res.json);
    if (!parsed.success) return null;
    return parsed.data.result === 'success' ? parsed.data.response : null;
  }

  private async post(path: string, payload: unknown, signal?: AbortSignal): Promise<ProxyResponse | null> {
    try {
      return await this.transport(path, payload, signal);
    } catch {
      return null;
    }
  }
}
