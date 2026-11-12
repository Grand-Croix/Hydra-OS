import type { PrefixDetail } from '@repo/api-client';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info, Network } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { usePrefix } from '~/components/prefixes/use-prefix';
import { SummaryChip } from '~/components/summary-chips';
import { IpamRoleBadge, IpamStatusBadge } from '~/components/vlans/vlan-cells';

export const prefixPanel = definePanel<PrefixDetail>(entityIcon('prefix'), {
  useItem: usePrefix,
  title: (prefix) => prefix.prefix,
  status: (prefix) => <IpamStatusBadge status={prefix.status} />,
  counts: (prefix) => [
    { label: 'Child prefixes', value: prefix.childCount },
    { label: 'IP ranges', value: prefix.ipRangeCount },
    { label: 'IP addresses', value: prefix.utilization.used },
  ],
  sections: (prefix) => (
    <>
      <DetailSection icon={Info} title="Prefix">
        <SummaryRow label="Utilization">
          <UtilizationBar percent={prefix.utilization.percent} className="w-48" />
        </SummaryRow>
        <SummaryRow label="Role">{prefix.role && <IpamRoleBadge role={prefix.role} />}</SummaryRow>
        <SummaryRow label="IPAM role">
          <SummaryChip kind="ipamRole" summary={prefix.prefixRole} />
        </SummaryRow>
        <SummaryRow label="Description">{prefix.description}</SummaryRow>
        <SummaryRow label="Tags">
          <TagChips tags={prefix.tags} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Network} title="Placement">
        <SummaryRow label="VRF">
          <SummaryChip kind="vrf" summary={prefix.vrf} />
        </SummaryRow>
        <SummaryRow label="Zone">
          <SummaryChip kind="zone" summary={prefix.zone} />
        </SummaryRow>
        <SummaryRow label="VLAN">
          <SummaryChip kind="vlan" summary={prefix.vlan} />
        </SummaryRow>
        <SummaryRow label="Parent">
          {prefix.parent && <EntityChip kind="prefix" id={prefix.parent.id} label={prefix.parent.prefix} />}
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(prefix.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(prefix.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (prefix) => (
    <PermittedAction resource="ipam" action="update">
      {(pending) => (
        <ButtonLink
          disabled={pending}
          variant="outline"
          to="/ipam/prefixes/$prefixId/edit"
          params={{ prefixId: prefix.id }}
        >
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (prefix) => linkOptions({ to: '/ipam/prefixes/$prefixId', params: { prefixId: prefix.id } }),
});
