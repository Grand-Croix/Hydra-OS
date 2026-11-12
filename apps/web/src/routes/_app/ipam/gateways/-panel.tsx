import type { Gateway } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { AddressChip, SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

function useGateway(id: string) {
  const { data, isPending } = tsr.getGateway.useQuery({
    queryKey: ['gateway', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const gatewayPanel = definePanel<Gateway>(entityIcon('gateway'), {
  useItem: useGateway,
  title: (gateway) => `Gateway ${gateway.gatewayIp.address}`,
  sections: (gateway) => (
    <>
      <DetailSection icon={Info} title="Gateway">
        <SummaryRow label="Gateway IP">
          <AddressChip summary={gateway.gatewayIp} />
        </SummaryRow>
        <SummaryRow label="Prefix">
          <EntityChip kind="prefix" id={gateway.prefix.id} label={gateway.prefix.prefix} />
        </SummaryRow>
        <SummaryRow label="VRF">
          <SummaryChip kind="vrf" summary={gateway.vrf} empty="Global" />
        </SummaryRow>
        <SummaryRow label="Routing priority">{gateway.routingPriority}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(gateway.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(gateway.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (gateway) => (
    <ButtonLink variant="outline" to="/ipam/gateways/$gatewayId/edit" params={{ gatewayId: gateway.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (gateway) => linkOptions({ to: '/ipam/gateways/$gatewayId', params: { gatewayId: gateway.id } }),
});
