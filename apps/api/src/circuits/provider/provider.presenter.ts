import type { Provider } from '@repo/api-client';
import type { ProviderRecord } from './provider.record';

export class ProviderPresenter {
  static toResponse(record: ProviderRecord): Provider {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      slug: data.slug,
      description: data.description,
      comments: data.comments,
      circuitCount: data._count?.circuits ?? 0,
      networkCount: data._count?.networks ?? 0,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
