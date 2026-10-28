import type { CircuitType } from '@repo/api-client';
import type { CircuitTypeRecord } from './circuit-type.record';

export class CircuitTypePresenter {
  static toResponse(record: CircuitTypeRecord): CircuitType {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      slug: data.slug,
      color: data.color,
      description: data.description,
      circuitCount: data._count?.circuits ?? 0,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
