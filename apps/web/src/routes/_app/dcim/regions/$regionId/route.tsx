import type { DcimRegion } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { REGION_TABS } from './-region-tabs';

export const Route = createFileRoute('/_app/dcim/regions/$regionId')({
  staticData: { breadcrumb: (data) => (data as DcimRegion)?.name ?? 'Region' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['region', params.regionId],
      queryFn: () => tsr.getRegion.query({ params: { id: params.regionId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load region');
    return response.body;
  },
  component: RegionLayout,
});

function RegionLayout() {
  const { regionId } = Route.useParams();
  const basePath = `/dcim/regions/${regionId}`;
  const { isInstanceOperator } = useIsInstanceOperator();

  const { data, isPending } = tsr.getRegion.useQuery({
    queryKey: ['region', regionId],
    queryData: { params: { id: regionId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Region Detail');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">Region not found.</p>;
  }

  const region = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {region.color && <ColorSwatch color={region.color} compact />}
            <TypewriterText text={region.name} />
          </span>
        }
        description={region.description ?? undefined}
        meta={
          <>
            <ClickToCopyString value={region.id} />
            <Badge variant="secondary">Zones {region.zoneCount}</Badge>
            <span>Slug: {region.slug}</span>
            <span>Priority: {region.priority}</span>
          </>
        }
        actions={
          isInstanceOperator && (
            <>
              <ButtonLink variant="outline" size="sm" to="/dcim/regions/$regionId/edit" params={{ regionId }}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
              <ButtonLink variant="destructive" size="sm" to="/dcim/regions/$regionId/delete" params={{ regionId }}>
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            </>
          )
        }
      >
        <DetailTabs basePath={basePath} tabs={REGION_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
