import type { DeviceModel } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { useServerTable, type ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

const parentRoute = getRouteApi('/_app/manufacturers/$manufacturerId');

const DeviceModelIcon = entityIcon('deviceModel');

const modelColumns: ServerColumnDef<DeviceModel>[] = [
  {
    id: 'model',
    accessorKey: 'model',
    header: 'Model',
    size: 240,
    cell: ({ row }) => <EntityChip kind="deviceModel" id={row.original.id} label={row.original.model} />,
  },
  {
    id: 'formFactor',
    accessorKey: 'formFactor',
    header: 'Form factor',
    size: 120,
    cell: ({ row }) => row.original.formFactor || <EmptyCell />,
  },
  {
    id: 'heightU',
    accessorKey: 'heightU',
    header: 'Height',
    size: 100,
    cell: ({ row }) => (row.original.heightU == null ? <EmptyCell /> : `${row.original.heightU}U`),
  },
  {
    id: 'maxPowerW',
    accessorKey: 'maxPowerW',
    header: 'Max power',
    size: 110,
    cell: ({ row }) => (row.original.maxPowerW == null ? <EmptyCell /> : `${row.original.maxPowerW} W`),
  },
  {
    id: 'deviceCount',
    accessorKey: 'deviceCount',
    header: 'Devices',
    size: 90,
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
];

export const Route = createFileRoute('/_app/manufacturers/$manufacturerId/device-models')({
  staticData: { breadcrumb: 'Device models' },
  component: ManufacturerDeviceModels,
});

function ManufacturerDeviceModels() {
  const { id } = parentRoute.useLoaderData();
  const table = useServerTable<DeviceModel>({ name: 'manufacturer-device-models', columns: modelColumns });
  const { data, isPending, isFetching } = tsr.listDeviceModels.useQuery({
    queryKey: ['device-models', { manufacturerId: id }, table.query],
    queryData: { query: { ...table.query, manufacturerId: id } },
    placeholderData: keepPreviousData,
  });
  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <DeviceModelIcon className="h-5 w-5" />
          Device models
        </CardTitle>
        <CardDescription>Device models made by this manufacturer.</CardDescription>
      </CardHeader>
      <CardContent>
        <ServerDataTable
          table={table}
          data={rows}
          meta={meta}
          isPending={isPending}
          isFetching={isFetching && !isPending}
          searchPlaceholder="Search device models..."
          searchLabel="Search device models"
          emptyMessage="No device models"
          onRowClick={(row) => table.openPanel(row.id)}
        />
      </CardContent>
      <EntityPanel
        kind="deviceModel"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </Card>
  );
}
