import type { CircuitTermination, Connection } from '@repo/api-client';
import { nameSummary } from 'src/common/summary-select';
import type { z } from 'zod';
import type { CircuitTerminationPersistenceSchema } from './circuit-termination.record';

type CircuitTerminationRow = z.infer<typeof CircuitTerminationPersistenceSchema>;

export class CircuitTerminationPresenter {
  static toResponse(data: CircuitTerminationRow, connection: Connection): CircuitTermination {
    return {
      id: data.id,
      termSide: data.termSide,
      portSpeed: data.portSpeed,
      upstreamSpeed: data.upstreamSpeed,
      xconnectId: data.xconnectId,
      description: data.description,
      circuitId: data.circuitId,
      zoneId: data.zoneId,
      zone: data.zone && { ...nameSummary(data.zone), region: nameSummary(data.zone.region) },
      providerNetworkId: data.providerNetworkId,
      providerNetwork: nameSummary(data.providerNetwork),
      ...connection,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
