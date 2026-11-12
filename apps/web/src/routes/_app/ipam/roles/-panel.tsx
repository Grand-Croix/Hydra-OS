import type { IpamPrefixVlanRole } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { tsr } from '~/lib/api';

function useIpamRole(id: string) {
  const { data, isPending } = tsr.getIpamRole.useQuery({
    queryKey: ['ipam-role', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const ipamRolePanel = definePanel<IpamPrefixVlanRole>(entityIcon('ipamRole'), {
  useItem: useIpamRole,
  title: (role) => role.name,
  counts: (role) => [
    { label: 'Prefixes', value: role.prefixCount },
    { label: 'IP ranges', value: role.ipRangeCount },
  ],
  sections: (role) => (
    <>
      <DetailSection icon={Info} title="Role">
        <SummaryRow label="Slug">
          <span className="font-mono">{role.slug}</span>
        </SummaryRow>
        <SummaryRow label="Weight">{role.weight}</SummaryRow>
        <SummaryRow label="Description">{role.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(role.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(role.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (role) => (
    <PermittedAction resource="ipam" action="update">
      {(pending) => (
        <ButtonLink disabled={pending} variant="outline" to="/ipam/roles/$roleId/edit" params={{ roleId: role.id }}>
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (role) => linkOptions({ to: '/ipam/roles/$roleId', params: { roleId: role.id } }),
});
