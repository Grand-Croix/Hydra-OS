import type { BgpSession } from '@repo/api-client';
import { BgpSessionStatusBadge } from '@repo/domain-ui/components/bgp-badges';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { ArrowDownToLine, ArrowUpFromLine, Clock, Info, ShieldCheck } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { AddressChip, AsnChip, CircuitChip, DeviceChip, SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

function useBgpSession(id: string) {
  const { data, isPending } = tsr.getBgpSession.useQuery({
    queryKey: ['bgp-session', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const bgpSessionPanel = definePanel<BgpSession>(entityIcon('bgpSession'), {
  useItem: useBgpSession,
  title: (session) => session.name,
  status: (session) => <BgpSessionStatusBadge status={session.status} />,
  sections: (session) => (
    <>
      <DetailSection icon={Info} title="Session">
        <SummaryRow label="Device">
          <DeviceChip summary={session.device} />
        </SummaryRow>
        <SummaryRow label="Description">{session.description}</SummaryRow>
        <SummaryRow label="Organization">
          <SummaryChip kind="organization" summary={session.organization} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={ArrowUpFromLine} title="Local side">
        <SummaryRow label="ASN">
          <AsnChip summary={session.localAsn} />
        </SummaryRow>
        <SummaryRow label="Address">
          <AddressChip summary={session.localAddress} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={ArrowDownToLine} title="Remote side">
        <SummaryRow label="ASN">
          <AsnChip summary={session.remoteAsn} />
        </SummaryRow>
        <SummaryRow label="Address">
          <AddressChip summary={session.remoteAddress} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={ShieldCheck} title="Policy">
        <SummaryRow label="Peer group">
          <SummaryChip kind="peerGroup" summary={session.peerGroup} />
        </SummaryRow>
        <SummaryRow label="Prefix list in">
          <SummaryChip kind="prefixList" summary={session.prefixListIn} />
        </SummaryRow>
        <SummaryRow label="Prefix list out">
          <SummaryChip kind="prefixList" summary={session.prefixListOut} />
        </SummaryRow>
        <SummaryRow label="Circuit">
          <CircuitChip summary={session.circuit} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(session.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(session.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (session) => (
    <ButtonLink variant="outline" to="/bgp/sessions/$sessionId/edit" params={{ sessionId: session.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (session) => linkOptions({ to: '/bgp/sessions/$sessionId', params: { sessionId: session.id } }),
});
