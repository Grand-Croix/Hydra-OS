import type { Circuit, Connection, TagSummary } from '@repo/api-client';
import { nameSummary } from 'src/common/summary-select';
import { CircuitTerminationPresenter } from '../circuit-termination/circuit-termination.presenter';
import type { CircuitRecord } from './circuit.record';

export class CircuitPresenter {
  static toResponse(record: CircuitRecord, tags: TagSummary[], connectionOf: (id: string) => Connection): Circuit {
    const data = record.data;
    return {
      id: data.id,
      cid: data.cid,
      status: data.status,
      installDate: data.installDate,
      terminationDate: data.terminationDate,
      commitRate: data.commitRate,
      description: data.description,
      comments: data.comments,
      providerId: data.providerId,
      provider: { id: data.provider.id, name: data.provider.name },
      circuitTypeId: data.circuitTypeId,
      circuitType: { id: data.circuitType.id, name: data.circuitType.name, color: data.circuitType.color },
      organizationId: data.organizationId,
      organization: nameSummary(data.organization),
      terminations: data.terminations.map((termination) =>
        CircuitTerminationPresenter.toResponse(termination, connectionOf(termination.id)),
      ),
      bgpSessionCount: data._count.bgpSessions,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
