import type { BridgeEndpoint } from './topology-types';

export function buildEndpoints(hostnames: Iterable<string>, port: number): BridgeEndpoint[] {
  const endpoints: BridgeEndpoint[] = [];
  for (const host of hostnames) {
    endpoints.push({ address: `${host}:${port}`, bridgeId: host });
  }
  return endpoints;
}
