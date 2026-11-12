import type { BgpSession } from '@repo/api-client';
import {
  asnSummary,
  circuitSummary,
  deviceRoleSummary,
  ipAddressSummary,
  nameSummary,
} from 'src/common/summary-select';
import type { BgpSessionRecord } from './bgp-session.record';

export class BgpSessionPresenter {
  static toResponse(record: BgpSessionRecord): BgpSession {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      status: data.status,
      description: data.description,
      deviceId: data.deviceId,
      localAsnId: data.localAsnId,
      remoteAsnId: data.remoteAsnId,
      localAddressId: data.localAddressId,
      remoteAddressId: data.remoteAddressId,
      peerGroupId: data.peerGroupId,
      prefixListInId: data.prefixListInId,
      prefixListOutId: data.prefixListOutId,
      circuitId: data.circuitId,
      organizationId: data.organizationId,
      device: deviceRoleSummary(data.device),
      localAsn: asnSummary(data.localAsn),
      remoteAsn: asnSummary(data.remoteAsn),
      localAddress: ipAddressSummary(data.localAddress),
      remoteAddress: ipAddressSummary(data.remoteAddress),
      peerGroup: nameSummary(data.peerGroup),
      prefixListIn: nameSummary(data.prefixListIn),
      prefixListOut: nameSummary(data.prefixListOut),
      circuit: circuitSummary(data.circuit),
      organization: nameSummary(data.organization),
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
