import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CHANGELOG } from '@repo/domain-ui/hooks/catalog-tabs';
import { withTabCounts, type ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { HeaderFactCopy } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, Fingerprint, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { EntityFact, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { IpamDetailLayoutSkeleton } from '~/routes/_app/ipam/-detail-layout-skeleton';
import { invalidateVrf, useVrf } from './use-vrf';

const VrfIcon = entityIcon('vrf');

export const VRF_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Prefixes', segment: 'prefixes' },
  { name: 'VLANs', segment: 'vlans' },
  { name: 'IP addresses', segment: 'ip-addresses' },
  { name: 'IP ranges', segment: 'ip-ranges' },
  CHANGELOG,
  { name: 'Metadata', segment: 'metadata' },
];

export function VrfDetailLayout({ vrfId, children }: { vrfId: string; children: ReactNode }) {
  const queryClient = useQueryClient();
  const { item: vrf, isPending } = useVrf(vrfId);
  useDocumentTitle(vrf?.name ?? 'VRF');

  return (
    <div className="space-y-6">
      {isPending && <IpamDetailLayoutSkeleton />}
      {!isPending && !vrf && <p className="text-text-muted py-8 text-center">VRF not found.</p>}
      {!isPending && vrf && (
        <PageHeader
          variant="detail"
          title={<TypewriterText text={vrf.name} />}
          description={vrf.description}
          facts={
            <>
              <HeaderFactCopy label="RD" icon={Fingerprint} value={vrf.rd} />
              <EntityFact label="Organization" kind="organization" target={vrf.organization} />
              <EntityFact label="Zone" kind="zone" target={vrf.zone} />
            </>
          }
          tags={
            <TagsEditor
              key={vrf.id}
              objectType="VRF"
              objectId={vrf.id}
              onSaved={() => void invalidateVrf(queryClient, vrf.id)}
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
                    to="/ipam/vrfs/$vrfId/edit"
                    params={{ vrfId }}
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
                    to="/ipam/vrfs/$vrfId/delete"
                    params={{ vrfId }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </ButtonLink>
                )}
              </PermittedAction>
            </>
          }
        >
          <DetailTabs
            basePath={`/ipam/vrfs/${vrfId}`}
            tabs={withTabCounts(VRF_TABS, {
              prefixes: vrf.prefixCount,
              vlans: vrf.vlanCount,
              'ip-addresses': vrf.ipAddressCount,
              'ip-ranges': vrf.ipRangeCount,
            })}
          />
        </PageHeader>
      )}
      {children}
    </div>
  );
}

export function VrfOverview({ vrfId }: { vrfId: string }) {
  const { item: vrf } = useVrf(vrfId);
  if (!vrf) return null;

  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard icon={VrfIcon} title="VRF">
          <SummaryRow label="Name">{vrf.name}</SummaryRow>
          <SummaryRow label="Route distinguisher">{vrf.rd && <span className="font-mono">{vrf.rd}</span>}</SummaryRow>
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={vrf.zone} />
          </SummaryRow>
          <SummaryRow label="Description">{vrf.description}</SummaryRow>
        </FactCard>
        <FactCard icon={BarChart3} title="Contents">
          <SummaryRow label="Prefixes">{vrf.prefixCount}</SummaryRow>
          <SummaryRow label="VLANs">{vrf.vlanCount}</SummaryRow>
          <SummaryRow label="IP addresses">{vrf.ipAddressCount}</SummaryRow>
          <SummaryRow label="IP ranges">{vrf.ipRangeCount}</SummaryRow>
        </FactCard>
      </FactGrid>
    </div>
  );
}
