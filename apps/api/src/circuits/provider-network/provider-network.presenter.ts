import type { ProviderNetwork } from '@repo/api-client';
import { nameSummary } from 'src/common/summary-select';
import type { ProviderNetworkRecord } from './provider-network.record';

export class ProviderNetworkPresenter {
  static toResponse(record: ProviderNetworkRecord, circuitCount: number): ProviderNetwork {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      description: data.description,
      comments: data.comments,
      providerId: data.providerId,
      provider: nameSummary(data.provider),
      circuitCount,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
