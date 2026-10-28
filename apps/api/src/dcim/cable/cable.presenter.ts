import type { DcimCable, DcimCableEnd, TagSummary } from '@repo/api-client';
import type { CableEnd, ResolvedCableEnds } from '@repo/device-domain';
import type { CableRecord } from './cable.record';

export function presentEnd(end: CableEnd | null): DcimCableEnd | null {
  if (!end) return null;
  return { port: end.port, device: end.device, circuit: end.circuit, rack: end.rack, zone: end.zone };
}

export class CablePresenter {
  static toResponse(record: CableRecord, ends: ResolvedCableEnds, tags: TagSummary[]): DcimCable {
    const data = record.data;
    return {
      id: data.id,
      type: data.type,
      status: data.status,
      label: data.label,
      color: data.color,
      length: data.length != null ? Number(data.length) : null,
      lengthUnit: data.lengthUnit,
      description: data.description,
      cableDetails: data.cableDetails,
      aTermination: presentEnd(ends.a),
      bTermination: presentEnd(ends.b),
      terminationCount: ends.terminationCount,
      typeMismatch: ends.typeMismatch,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
