import type { DcimRackDetail, RackSummary } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { RackStatusBadge } from '@repo/domain-ui/components/rack-views';
import { RACK_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Button } from '@repo/ui/components/button';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFactCopy } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Hash, Pencil, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { useRack, useRackActions } from '~/components/racks/use-rack';
import { TagsEditor } from '~/components/tags-editor';
import { tsr } from '~/lib/api';
import { loadDetailItem } from '~/lib/load-detail';

export const Route = createFileRoute('/_app/dcim/racks/$rackId')({
  staticData: { breadcrumb: (data) => (data as DcimRackDetail | null)?.name ?? 'Rack' },
  loader: ({ context: { queryClient }, params }) =>
    loadDetailItem(queryClient, 'rack', {
      queryKey: ['dcim-rack', params.rackId],
      queryFn: () => tsr.getDcimRack.query({ params: { id: params.rackId } }),
    }),
  component: RackLayout,
});

function RackLayout() {
  const { rackId } = Route.useParams();
  const { item: rack, isPending } = useRack(rackId);
  const actions = useRackActions();

  useDocumentTitle(rack?.name ?? 'Rack Detail');

  return (
    <div className="space-y-6">
      {isPending && (
        <>
          <div className="space-y-3">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-96" />
          </div>
          <Skeleton className="h-64 w-full" />
        </>
      )}
      {!isPending && !rack && <p className="text-text-muted py-8 text-center">Rack not found.</p>}
      {!isPending && rack && (
        <PageHeader
          variant="detail"
          title={<TypewriterText text={rack.name} />}
          meta={<RackStatusBadge status={rack.status} />}
          facts={
            <>
              <HeaderFactCopy label="Facility ID" icon={Hash} value={rack.facilityId} />
              <EntityFact label="Role" kind="rackRole" target={rack.role} />
              <EntityFact label="Region" kind="region" target={rack.zone.region} />
              <EntityFact label="Zone" kind="zone" target={rack.zone} />
            </>
          }
          tags={<TagsEditor key={rack.id} objectType="RACK" objectId={rack.id} />}
          actions={
            <>
              {actions.showsEdit && (
                <ButtonLink
                  variant="outline"
                  size="sm"
                  to="/dcim/racks/$rackId/edit"
                  params={{ rackId }}
                  disabled={actions.disabled}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </ButtonLink>
              )}
              {actions.showsDelete && (
                <ButtonLink
                  variant="destructive"
                  size="sm"
                  to="/dcim/racks/$rackId/delete"
                  params={{ rackId }}
                  disabled={actions.disabled}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </ButtonLink>
              )}
              <SiblingLink sibling={rack.siblings.prev} direction="prev" />
              <SiblingLink sibling={rack.siblings.next} direction="next" />
            </>
          }
        >
          <DetailTabs basePath={`/dcim/racks/${rackId}`} tabs={RACK_TABS} />
        </PageHeader>
      )}
      <Outlet />
    </div>
  );
}

function SiblingLink({ sibling, direction }: { sibling: RackSummary | null; direction: 'prev' | 'next' }) {
  const Icon = direction === 'prev' ? ChevronLeft : ChevronRight;
  const label = direction === 'prev' ? 'Previous rack in zone' : 'Next rack in zone';
  if (!sibling) {
    return (
      <Button variant="outline" size="sm" disabled aria-label={label}>
        <Icon className="h-4 w-4" />
      </Button>
    );
  }
  return (
    <ButtonLink
      variant="outline"
      size="sm"
      to="/dcim/racks/$rackId"
      params={{ rackId: sibling.id }}
      aria-label={`${label}: ${sibling.name}`}
    >
      <Icon className="h-4 w-4" />
    </ButtonLink>
  );
}
