import type { DeviceModel } from '@repo/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { createFileRoute, getRouteApi, useNavigate } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { tsr } from '~/lib/api';

const parentRoute = getRouteApi('/_app/manufacturers/$manufacturerId');

const DeviceModelIcon = entityIcon('deviceModel');

const modelColumns: ColumnDef<DeviceModel>[] = [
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
  const { name } = parentRoute.useLoaderData();
  const navigate = useNavigate();
  const { data } = tsr.listDeviceModels.useQuery({
    queryKey: ['device-models', { manufacturer: name }],
    queryData: { query: { manufacturer: name } },
  });
  const rows = data?.status === 200 ? data.body : [];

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
        <DataTable
          columns={modelColumns}
          data={rows}
          emptyMessage="No device models"
          onRowClick={(row) => void navigate({ to: '/device-models/$modelId', params: { modelId: row.id } })}
        />
      </CardContent>
    </Card>
  );
}
