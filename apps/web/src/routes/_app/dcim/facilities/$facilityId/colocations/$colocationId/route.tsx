import type { ColocationDetail } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute, notFound } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { EntityChip } from '~/components/entity-chip';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { COLOCATION_TABS } from './-colocation-tabs';

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/$colocationId')({
  staticData: {
    hideFacilityHeader: true,
    breadcrumb: (data) => (data as ColocationDetail)?.name ?? 'Colocation',
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['colocation', params.facilityId, params.colocationId],
      queryFn: () => tsr.getColocation.query({ params }),
    });
    // A loader throw skips the component, so a 404 must take the notFound path to show the not-found copy.
    if (response.status === 404) throw notFound();
    if (response.status !== 200) throw new Error('Failed to load colocation');
    return response.body;
  },
  component: ColocationLayout,
  notFoundComponent: ColocationNotFound,
});

function ColocationNotFound() {
  return <p className="text-text-muted py-8 text-center">Colocation not found.</p>;
}

function ColocationLayout() {
  const { facilityId, colocationId } = Route.useParams();
  const basePath = `/dcim/facilities/${facilityId}/colocations/${colocationId}`;
  const { isInstanceOperator } = useIsInstanceOperator();

  const { data, isPending } = tsr.getColocation.useQuery({
    queryKey: ['colocation', facilityId, colocationId],
    queryData: { params: { facilityId, colocationId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Colocation Detail');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!data || data.status !== 200) return <ColocationNotFound />;

  const colocation = data.body;
  const params = { facilityId, colocationId };

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={colocation.name} />}
        description={colocation.notes ?? undefined}
        meta={
          <>
            <EntityChip kind="facility" id={colocation.facility.id} label={colocation.facility.name} />
            <Badge variant="secondary">Zones {colocation.zoneCount}</Badge>
            <Badge variant="secondary">Contacts {colocation.contactCount}</Badge>
          </>
        }
        actions={
          isInstanceOperator && (
            <>
              <ButtonLink
                variant="outline"
                size="sm"
                to="/dcim/facilities/$facilityId/colocations/$colocationId/edit"
                params={params}
              >
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
              <ButtonLink
                variant="destructive"
                size="sm"
                to="/dcim/facilities/$facilityId/colocations/$colocationId/delete"
                params={params}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            </>
          )
        }
      >
        <DetailTabs basePath={basePath} tabs={COLOCATION_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
