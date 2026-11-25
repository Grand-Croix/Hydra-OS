import type { CollectorContext } from '../collector.types';
import { interfaceNameResolver } from '../interface-name';

export function makeCollectorContext(rawBundle: CollectorContext['rawBundle']): CollectorContext {
  return {
    runId: 'run-1',
    deviceId: 'device-1',
    device: {} as CollectorContext['device'],
    rawBundle,
    logger: {} as CollectorContext['logger'],
    resolveInterfaceName: interfaceNameResolver(rawBundle.ip_a),
    zoneEastWestNetworkType: null,
    zoneDefaultEgressType: null,
  };
}
