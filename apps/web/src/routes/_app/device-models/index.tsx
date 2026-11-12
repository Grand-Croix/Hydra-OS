import type { DeviceModel } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';
import { DEVICE_MODEL_GROUP_TABS } from '~/lib/listing-tabs';

const DeviceModelIcon = entityIcon('deviceModel');

const columns: ServerColumnDef<DeviceModel>[] = [
  {
    id: 'manufacturer',
    header: 'Manufacturer',
    sortField: 'manufacturer',
    size: 180,
    cell: ({ row }) => <SummaryChip kind="manufacturer" summary={row.original.manufacturer} />,
  },
  {
    id: 'model',
    accessorKey: 'model',
    header: 'Model',
    sortField: 'model',
    size: 240,
    cell: ({ row }) => <EntityChip kind="deviceModel" id={row.original.id} label={row.original.model} />,
  },
  {
    id: 'formFactor',
    accessorKey: 'formFactor',
    header: 'Form factor',
    sortField: 'formFactor',
    size: 120,
    cell: ({ row }) => row.original.formFactor || <EmptyCell />,
  },
  {
    id: 'heightU',
    accessorKey: 'heightU',
    header: 'Height (U)',
    sortField: 'heightU',
    size: 100,
    breakpoint: 'tablet',
    cell: ({ row }) => row.original.heightU ?? <EmptyCell />,
  },
  {
    id: 'isFullDepth',
    accessorKey: 'isFullDepth',
    header: 'Full depth',
    size: 100,
    breakpoint: 'tablet',
    cell: ({ row }) => (row.original.isFullDepth ? 'Yes' : 'No'),
  },
  {
    id: 'maxPowerW',
    accessorKey: 'maxPowerW',
    header: 'Max power (W)',
    sortField: 'maxPowerW',
    size: 120,
    breakpoint: 'desktop',
    cell: ({ row }) => row.original.maxPowerW ?? <EmptyCell />,
  },
  { id: 'deviceCount', accessorKey: 'deviceCount', header: 'Devices', size: 90, breakpoint: 'tablet' },
  {
    id: 'slug',
    accessorKey: 'slug',
    header: 'Slug',
    size: 200,
    defaultHidden: true,
    cell: ({ row }) => row.original.slug || <EmptyCell />,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    defaultHidden: true,
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
];

const filterFields: FilterFieldConfig[] = [
  { field: 'manufacturer', label: 'Manufacturer', type: 'string' },
  { field: 'formFactor', label: 'Form factor', type: 'string' },
];

export const Route = createFileRoute('/_app/device-models/')({
  component: DeviceModelsPage,
});

function DeviceModelsPage() {
  useDocumentTitle('Device Models');
  const table = useServerTable<DeviceModel>({ name: 'device-models', columns, filterFields });

  const { data, isPending, isLoading, isFetching } = tsr.listDeviceModels.useQuery({
    queryKey: ['device-models', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const hasFilters = Boolean(table.search) || table.activeFilters.length > 0;
  const isBlankSlate = !isLoading && !isFetching && meta?.totalItems === 0 && !hasFilters;

  const createButton = (size?: 'sm') => (
    <PermissionButtonLink resource="device-model" action="create" size={size} to="/device-models/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Device Model
    </PermissionButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Device Models"
        description="Hardware models by manufacturer, with how many devices use each one."
        actions={createButton('sm')}
      >
        <ListingTabs tabs={DEVICE_MODEL_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <DeviceModelIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No device models yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Device models describe the hardware your devices run on: manufacturer, size and power.
            </p>
            {createButton()}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search by manufacturer, model or slug..."
              searchLabel="Search device models"
              searchableFields={['Manufacturer', 'Model', 'Slug']}
              emptyMessage="No device models found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="deviceModel"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
