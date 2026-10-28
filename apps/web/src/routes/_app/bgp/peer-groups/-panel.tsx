import type { BgpPeerGroup } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

function usePeerGroup(id: string) {
  const { data, isPending } = tsr.getBgpPeerGroup.useQuery({
    queryKey: ['bgp-peer-group', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const peerGroupPanel = definePanel<BgpPeerGroup>(entityIcon('peerGroup'), {
  useItem: usePeerGroup,
  title: (group) => group.name,
  counts: (group) => [{ label: 'Sessions', value: group.sessionCount }],
  sections: (group) => (
    <>
      <DetailSection icon={Info} title="Peer group">
        <SummaryRow label="Description">{group.description}</SummaryRow>
        <SummaryRow label="Organization">
          <SummaryChip kind="organization" summary={group.organization} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(group.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(group.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (group) => (
    <ButtonLink variant="outline" to="/bgp/peer-groups/$peerGroupId/edit" params={{ peerGroupId: group.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (group) => linkOptions({ to: '/bgp/peer-groups/$peerGroupId', params: { peerGroupId: group.id } }),
});
