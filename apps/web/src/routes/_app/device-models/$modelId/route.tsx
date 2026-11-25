import type { DeviceModelDetail } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { deviceModelLabel } from '@repo/domain-ui/components/device-views';
import { DEVICE_MODEL_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Box, Code, HardDrive, MoveVertical, Pencil, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { tsr } from '~/lib/api';
import { loadDetailItem } from '~/lib/load-detail';

export const Route = createFileRoute('/_app/device-models/$modelId')({
  staticData: {
    breadcrumb: (data) => {
      const model = data as DeviceModelDetail | null | undefined;
      return model ? deviceModelLabel(model) : 'Device Model';
    },
  },
  loader: ({ context: { queryClient }, params }) =>
    loadDetailItem(queryClient, 'device model', {
      queryKey: ['device-model', params.modelId],
      queryFn: () => tsr.getDeviceModel.query({ params: { id: params.modelId } }),
    }),
  component: DeviceModelLayout,
});

function DeviceModelLayout() {
  const { modelId } = Route.useParams();
  const basePath = `/device-models/${modelId}`;

  const { data, isPending } = tsr.getDeviceModel.useQuery({
    queryKey: ['device-model', modelId],
    queryData: { params: { id: modelId } },
  });

  const model = data?.status === 200 ? data.body : null;
  useDocumentTitle(model ? deviceModelLabel(model) : 'Device Model Detail');

  return (
    <div className="space-y-6">
      {isPending && (
        <>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-96" />
          <Skeleton className="h-64 w-full" />
        </>
      )}
      {!isPending && !model && <p className="text-text-muted py-8 text-center">Device model not found.</p>}
      {!isPending && model && (
        <PageHeader
          variant="detail"
          title={<TypewriterText text={model.model} />}
          description={model.description}
          facts={
            <>
              <EntityFact label="Manufacturer" kind="manufacturer" target={model.manufacturer} />
              <HeaderFact label="Height" icon={MoveVertical}>
                {model.heightU != null && `${model.heightU}U`}
              </HeaderFact>
              <HeaderFact label="Form factor" icon={Box}>
                {model.formFactor}
              </HeaderFact>
              <HeaderFact label="Devices" icon={HardDrive}>
                {model.deviceCount}
              </HeaderFact>
              <HeaderFact label="Slug" icon={Code}>
                {model.slug}
              </HeaderFact>
            </>
          }
          actions={
            <>
              <PermissionButtonLink
                resource="device-model"
                action="update"
                variant="outline"
                size="sm"
                to="/device-models/$modelId/edit"
                params={{ modelId }}
              >
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </PermissionButtonLink>
              <PermissionButtonLink
                resource="device-model"
                action="delete"
                variant="destructive"
                size="sm"
                to="/device-models/$modelId/delete"
                params={{ modelId }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </PermissionButtonLink>
            </>
          }
        >
          <DetailTabs basePath={basePath} tabs={DEVICE_MODEL_TABS} />
        </PageHeader>
      )}
      <Outlet />
    </div>
  );
}
