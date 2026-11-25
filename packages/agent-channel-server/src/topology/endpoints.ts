import type { ZoneControllerTopologyEndpoint } from './topology-types';

export function buildEndpoints(hostnames: Iterable<string>, port: number): ZoneControllerTopologyEndpoint[] {
  const endpoints: ZoneControllerTopologyEndpoint[] = [];
  for (const host of hostnames) {
    endpoints.push({ address: `${host}:${port}`, bridgeId: host });
  }
  return endpoints;
}
