import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CHANGELOG } from '@repo/domain-ui/hooks/catalog-tabs';
import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { MetadataCard } from '@repo/ui/components/metadata-card';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { Link2, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { PrefixesCard } from '~/components/ipam/related-cards';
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
        title={<TypewriterText text={`${vlan.name} (${vlan.vid})`} />}
        description={vlan.description ?? undefined}
        meta={
          <>
            <ClickToCopyString value={vlan.id} />
            <IpamStatusBadge status={vlan.status} />
            {vlan.zone ? <EntityChip kind="zone" id={vlan.zone.id} label={vlan.zone.name} /> : null}
            <span>Prefixes: {vlan.prefixCount}</span>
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
            <ButtonLink variant="outline" size="sm" to="/ipam/vlans/$vlanId/edit" params={{ vlanId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink variant="destructive" size="sm" to="/ipam/vlans/$vlanId/delete" params={{ vlanId }}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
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
      <div className="grid gap-4 sm:grid-cols-2">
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
      </div>
      <MetadataCard id={vlan.id} createdAt={vlan.createdAt} updatedAt={vlan.updatedAt} />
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
