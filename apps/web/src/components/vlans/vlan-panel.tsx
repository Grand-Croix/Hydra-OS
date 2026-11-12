import type { Vlan } from '@repo/api-client';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { linkOptions } from '@tanstack/react-router';
import { Info, Link2, Tag } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { useVlan } from './use-vlan';
import { IpamRoleBadge, IpamStatusBadge } from './vlan-cells';

export const vlanPanel = definePanel<Vlan>(entityIcon('vlan'), {
  useItem: useVlan,
  title: (vlan) => `${vlan.name} (${vlan.vid})`,
  status: (vlan) => <IpamStatusBadge status={vlan.status} />,
  counts: (vlan) => [{ label: 'Prefixes', value: vlan.prefixCount }],
  sections: (vlan) => (
    <>
      <DetailSection icon={Info} title="VLAN">
        <SummaryRow label="VID">{vlan.vid}</SummaryRow>
        <SummaryRow label="Role">
          <IpamRoleBadge role={vlan.role} />
        </SummaryRow>
        <SummaryRow label="Description">{vlan.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Link2} title="Assignment">
        <SummaryRow label="Zone">
          <SummaryChip kind="zone" summary={vlan.zone} />
        </SummaryRow>
        <SummaryRow label="Group">
          <SummaryChip kind="vlanGroup" summary={vlan.vlanGroup} />
        </SummaryRow>
        <SummaryRow label="VRF">
          <SummaryChip kind="vrf" summary={vlan.vrf} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Tag} title="Tags">
        <TagChips tags={vlan.tags} />
      </DetailSection>
    </>
  ),
  actions: (vlan) => (
    <PermittedAction resource="ipam" action="update">
      {(pending) => (
        <ButtonLink disabled={pending} variant="outline" to="/ipam/vlans/$vlanId/edit" params={{ vlanId: vlan.id }}>
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (vlan) => linkOptions({ to: '/ipam/vlans/$vlanId', params: { vlanId: vlan.id } }),
});
