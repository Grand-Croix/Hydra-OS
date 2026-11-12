import type { VlanGroup } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { linkOptions } from '@tanstack/react-router';
import { Info } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { useVlanGroup } from './use-vlan-group';
import { vidRange } from './vlan-group-format';

export const vlanGroupPanel = definePanel<VlanGroup>(entityIcon('vlanGroup'), {
  useItem: useVlanGroup,
  title: (group) => group.name,
  counts: (group) => [{ label: 'VLANs', value: group.vlanCount }],
  sections: (group) => (
    <DetailSection icon={Info} title="VLAN group">
      <SummaryRow label="Zone">
        <SummaryChip kind="zone" summary={group.zone} empty="Global" />
      </SummaryRow>
      <SummaryRow label="VID range">{vidRange(group)}</SummaryRow>
      <SummaryRow label="Description">{group.description}</SummaryRow>
    </DetailSection>
  ),
  // Global groups are read-only for customers: the API 404s their update and delete.
  actions: (group) =>
    group.zoneId && (
      <PermittedAction resource="ipam" action="update">
        {(pending) => (
          <ButtonLink
            disabled={pending}
            variant="outline"
            to="/ipam/vlan-groups/$vlanGroupId/edit"
            params={{ vlanGroupId: group.id }}
          >
            Edit
          </ButtonLink>
        )}
      </PermittedAction>
    ),
  fullPage: (group) => linkOptions({ to: '/ipam/vlan-groups/$vlanGroupId', params: { vlanGroupId: group.id } }),
});
