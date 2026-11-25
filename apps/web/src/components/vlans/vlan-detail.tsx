import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CHANGELOG } from '@repo/domain-ui/hooks/catalog-tabs';
import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { Link2, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { EntityFact, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { PrefixesCard } from '~/components/ipam/related-cards';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { IpamDetailLayoutSkeleton } from '~/routes/_app/ipam/-detail-layout-skeleton';
import { invalidateVlan, useVlan } from './use-vlan';
import { IpamRoleBadge, IpamStatusBadge } from './vlan-cells';

const VlanIcon = entityIcon('vlan');

export const VLAN_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Prefixes', segment: 'prefixes' },
  CHANGELOG,
  { name: 'Metadata', segment: 'metadata' },
];

export function VlanDetailLayout({ vlanId, children }: { vlanId: string; children: ReactNode }) {
  const queryClient = useQueryClient();
  const { item: vlan, isPending } = useVlan(vlanId);
  useDocumentTitle(vlan ? `${vlan.name} (${vlan.vid})` : 'VLAN');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!vlan) {
    return <p className="text-text-muted py-8 text-center">VLAN not found.</p>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={`${vlan.name} (${vlan.vid})`} />}
        description={vlan.description}
        meta={<IpamStatusBadge status={vlan.status} />}
        facts={
          <>
            <EntityFact label="Zone" kind="zone" target={vlan.zone} />
            <HeaderFactLink
              to="/ipam/vlans/$vlanId/prefixes"
              params={{ vlanId }}
              label="Prefixes"
              icon={entityIcon('prefix')}
            >
              {vlan.prefixCount}
            </HeaderFactLink>
          </>
        }
        tags={
          <TagsEditor
            key={vlan.id}
            objectType="VLAN"
            objectId={vlan.id}
            onSaved={() => void invalidateVlan(queryClient, vlan.id)}
          />
        }
        actions={
          <>
            <PermittedAction resource="ipam" action="update">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="outline"
                  size="sm"
                  to="/ipam/vlans/$vlanId/edit"
                  params={{ vlanId }}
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
                  to="/ipam/vlans/$vlanId/delete"
                  params={{ vlanId }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </ButtonLink>
              )}
            </PermittedAction>
          </>
        }
      >
        <DetailTabs basePath={`/ipam/vlans/${vlanId}`} tabs={VLAN_TABS} />
      </PageHeader>
      {children}
    </div>
  );
}

export function VlanOverview({ vlanId }: { vlanId: string }) {
  const { item: vlan } = useVlan(vlanId);
  if (!vlan) return null;

  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard icon={VlanIcon} title="VLAN">
          <SummaryRow label="VID">
            <span className="font-mono">{vlan.vid}</span>
          </SummaryRow>
          <SummaryRow label="Name">{vlan.name}</SummaryRow>
          <SummaryRow label="Status">
            <IpamStatusBadge status={vlan.status} />
          </SummaryRow>
          <SummaryRow label="Role">
            <IpamRoleBadge role={vlan.role} />
          </SummaryRow>
          <SummaryRow label="Tag on servers">{vlan.tagServers ? 'Yes' : 'No'}</SummaryRow>
          <SummaryRow label="Tag on zone controllers">{vlan.tagBridges ? 'Yes' : 'No'}</SummaryRow>
          <SummaryRow label="Description">{vlan.description}</SummaryRow>
        </FactCard>
        <FactCard icon={Link2} title="Assignment">
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={vlan.zone} />
          </SummaryRow>
          <SummaryRow label="Group">
            <SummaryChip kind="vlanGroup" summary={vlan.vlanGroup} />
          </SummaryRow>
          <SummaryRow label="VRF">
            <SummaryChip kind="vrf" summary={vlan.vrf} />
          </SummaryRow>
          <SummaryRow label="Prefixes">{vlan.prefixCount}</SummaryRow>
        </FactCard>
      </FactGrid>
    </div>
  );
}

export function VlanPrefixes({ vlanId }: { vlanId: string }) {
  return (
    <PrefixesCard
      filter={{ vlanId }}
      description="Subnets carried on this VLAN; netplan tags their addresses with its VID."
      emptyMessage="No prefixes on this VLAN"
    />
  );
}
