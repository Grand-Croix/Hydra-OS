import type { IpRange } from '@repo/api-client';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime, ipRangeLabel, ipRangeUtilization } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info, Network } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';

function useIpRange(id: string) {
  const { data, isPending } = tsr.getIpRange.useQuery({
    queryKey: ['ip-range', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const ipRangePanel = definePanel<IpRange>(entityIcon('ipRange'), {
  useItem: useIpRange,
  title: ipRangeLabel,
  status: (range) => <IpamStatusBadge status={range.status} />,
  counts: (range) => [{ label: 'IP addresses', value: range.usedCount }],
  sections: (range) => (
    <>
      <DetailSection icon={Info} title="Range">
        <SummaryRow label="Size">{range.size}</SummaryRow>
        <SummaryRow label="Utilization">{ipRangeUtilization(range)}</SummaryRow>
        <SummaryRow label="Purpose">{range.purpose}</SummaryRow>
        <SummaryRow label="Tags">
          <TagChips tags={range.tags} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Network} title="Placement">
        <SummaryRow label="Prefix">
          <EntityChip kind="prefix" id={range.prefix.id} label={range.prefix.prefix} />
        </SummaryRow>
        <SummaryRow label="VRF">
          <SummaryChip kind="vrf" summary={range.vrf} />
        </SummaryRow>
        <SummaryRow label="Zone">
          <SummaryChip kind="zone" summary={range.zone} />
        </SummaryRow>
        <SummaryRow label="Role">
          <SummaryChip kind="ipamRole" summary={range.role} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(range.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(range.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (range) => (
    <PermittedAction resource="ipam" action="update">
      {(pending) => (
        <ButtonLink
          disabled={pending}
          variant="outline"
          to="/ipam/ip-ranges/$ipRangeId/edit"
          params={{ ipRangeId: range.id }}
        >
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (range) => linkOptions({ to: '/ipam/ip-ranges/$ipRangeId', params: { ipRangeId: range.id } }),
});
