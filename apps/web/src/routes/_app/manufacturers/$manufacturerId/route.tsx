import type { Manufacturer } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { MANUFACTURER_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Badge } from '@repo/ui/components/badge';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/manufacturers/$manufacturerId')({
  staticData: { breadcrumb: (data) => (data as Manufacturer)?.name ?? 'Manufacturer' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['manufacturer', params.manufacturerId],
      queryFn: () => tsr.getManufacturer.query({ params: { id: params.manufacturerId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load manufacturer');
    return response.body;
  },
  component: ManufacturerLayout,
});

function ManufacturerLayout() {
  const { manufacturerId } = Route.useParams();
  const basePath = `/manufacturers/${manufacturerId}`;

  const { data, isPending } = tsr.getManufacturer.useQuery({
    queryKey: ['manufacturer', manufacturerId],
    queryData: { params: { id: manufacturerId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Manufacturer Detail');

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
    return <p className="text-text-muted py-8 text-center">Manufacturer not found.</p>;
  }

  const manufacturer = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={manufacturer.name} />}
        description={manufacturer.description ?? undefined}
        meta={
          <>
            <Badge variant="secondary">Device models {manufacturer.deviceModelCount}</Badge>
            {manufacturer.slug && <span>Slug: {manufacturer.slug}</span>}
          </>
        }
        actions={
          <>
            <PermissionButtonLink
              resource="manufacturer"
              action="update"
              variant="outline"
              size="sm"
              to="/manufacturers/$manufacturerId/edit"
              params={{ manufacturerId }}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </PermissionButtonLink>
            <PermissionButtonLink
              resource="manufacturer"
              action="delete"
              variant="destructive"
              size="sm"
              to="/manufacturers/$manufacturerId/delete"
              params={{ manufacturerId }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </PermissionButtonLink>
          </>
        }
      >
        <DetailTabs basePath={basePath} tabs={MANUFACTURER_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
