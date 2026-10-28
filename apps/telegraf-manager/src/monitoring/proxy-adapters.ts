import type { BridgeProxyClient } from '../bridge/bridge-proxy.client';

import type { ChassisStatusReader, RedfishProbeClient } from './device-sensors/device-sensors.types';

const CHASSIS_STATUS_COMMAND = ['chassis', 'status'];

// The profiler/collector thread jobId=deviceId at every call site; bmcIp/username/password are
// ignored here — the bridge proxy resolves and decrypts creds by device_id, and owns 401/403 retry.
export class ProxyRedfishProbeClient implements RedfishProbeClient {
  authRejected = false;

  constructor(private readonly proxy: BridgeProxyClient) {}

  resetAuth(): void {
    this.authRejected = false;
  }

  async get(
    _bmcIp: string,
    path: string,
    opts: { username: string; password: string; jobId?: string; signal?: AbortSignal },
  ): Promise<Record<string, unknown> | null> {
    const { body, authRejected } = await this.proxy.redfishGet(opts.jobId ?? '', path, undefined, opts.signal);
    // sticky until resetAuth(), matching the bridge probe: one rejection condemns the scrape.
    if (authRejected) this.authRejected = true;
    return body;
  }
}

export class ProxyChassisStatusReader implements ChassisStatusReader {
  constructor(private readonly proxy: BridgeProxyClient) {}

  read(deviceId: string): Promise<string | null> {
    return this.proxy.ipmiCommand(deviceId, CHASSIS_STATUS_COMMAND);
  }
}
