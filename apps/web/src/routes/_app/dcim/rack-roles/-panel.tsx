import type { DcimRackRole } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';

import { definePanel } from '@repo/ui/components/entity-panel';
import { entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

function useRackRole(id: string) {
  const { data, isPending } = tsr.getDcimRackRole.useQuery({
    queryKey: ['dcim-rack-role', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const rackRolePanel = definePanel<DcimRackRole>(entityIcon('rackRole'), {
  useItem: useRackRole,
  title: (role) => role.name,
  status: (role) => (role.color ? <ColorSwatch color={role.color} compact /> : null),
  counts: (role) => [{ label: 'Racks', value: role.rackCount }],
  sections: (role) => (
    <>
      <DetailSection icon={Info} title="Rack role">
        <SummaryRow label="Slug">{role.slug}</SummaryRow>
        <SummaryRow label="Color">{role.color ? <ColorSwatch color={role.color} /> : null}</SummaryRow>
        <SummaryRow label="Description">{role.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(role.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(role.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (role) => (
    <OperatorOnly>
      <ButtonLink variant="outline" to="/dcim/rack-roles/$roleId/edit" params={{ roleId: role.id }}>
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (role) => linkOptions({ to: '/dcim/rack-roles/$roleId', params: { roleId: role.id } }),
});
