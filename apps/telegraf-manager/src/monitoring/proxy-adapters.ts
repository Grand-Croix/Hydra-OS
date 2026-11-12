import type { BridgeProxyClient } from '../bridge/bridge-proxy.client';

import type { IpmiReader } from './device-sensors/device-sensors.types';

export class ProxyIpmiReader implements IpmiReader {
  constructor(private readonly proxy: BridgeProxyClient) {}

  read(deviceId: string, command: readonly string[]): Promise<string | null> {
    return this.proxy.ipmiCommand(deviceId, [...command]);
  }
}
