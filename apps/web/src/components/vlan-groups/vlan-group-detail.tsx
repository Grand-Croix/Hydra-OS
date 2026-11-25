import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CHANGELOG } from '@repo/domain-ui/hooks/catalog-tabs';
import { withTabCounts, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { ListOrdered, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { EntityFact, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { IpamDetailLayoutSkeleton } from '~/routes/_app/ipam/-detail-layout-skeleton';
import { useVlanGroup } from './use-vlan-group';
import { vidRange } from './vlan-group-format';

const VlanGroupIcon = entityIcon('vlanGroup');

export const VLAN_GROUP_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'VLANs', segment: 'vlans' },
  CHANGELOG,
  { name: 'Metadata', segment: 'metadata' },
];

export function VlanGroupDetailLayout({ vlanGroupId, children }: { vlanGroupId: string; children: ReactNode }) {
  const { item: group, isPending } = useVlanGroup(vlanGroupId);
  useDocumentTitle(group?.name ?? 'VLAN group');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!group) {
    return <p className="text-text-muted py-8 text-center">VLAN group not found.</p>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={group.name} />}
        description={group.description}
        meta={!group.zone && <Badge variant="secondary">Global</Badge>}
        facts={
          <>
            <EntityFact label="Zone" kind="zone" target={group.zone} />
            <HeaderFact label="VID range" icon={ListOrdered}>
              {vidRange(group)}
            </HeaderFact>
          </>
        }
        actions={
          group.zoneId && (
            <>
              <PermittedAction resource="ipam" action="update">
                {(pending) => (
                  <ButtonLink
                    disabled={pending}
                    variant="outline"
                    size="sm"
                    to="/ipam/vlan-groups/$vlanGroupId/edit"
                    params={{ vlanGroupId }}
                  >
                    <Pencil className="mr-2 h-4 w-4" />
                    Edit
                  </ButtonLink>
                )}
              </PermittedAction>
              <PermittedAction resource="ipam" action="delete">
                {(pending) => (
                  <ButtonLink
                    disabled={pending}
                    variant="destructive"
                    size="sm"
                    to="/ipam/vlan-groups/$vlanGroupId/delete"
                    params={{ vlanGroupId }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </ButtonLink>
                )}
              </PermittedAction>
            </>
          )
        }
      >
        <DetailTabs
          basePath={`/ipam/vlan-groups/${vlanGroupId}`}
          tabs={withTabCounts(VLAN_GROUP_TABS, { vlans: group.vlanCount })}
        />
      </PageHeader>
      {children}
    </div>
  );
}

export function VlanGroupOverview({ vlanGroupId }: { vlanGroupId: string }) {
  const { item: group } = useVlanGroup(vlanGroupId);
  if (!group) return null;

  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard icon={VlanGroupIcon} title="VLAN group">
          <SummaryRow label="Name">{group.name}</SummaryRow>
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={group.zone} empty="Global" />
          </SummaryRow>
          <SummaryRow label="VID range">
            <span className="font-mono">{vidRange(group)}</span>
          </SummaryRow>
          <SummaryRow label="VLANs">{group.vlanCount}</SummaryRow>
          <SummaryRow label="Description">{group.description}</SummaryRow>
        </FactCard>
      </FactGrid>
    </div>
  );
}
