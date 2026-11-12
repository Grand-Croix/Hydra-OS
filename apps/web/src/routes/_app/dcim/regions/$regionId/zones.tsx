import type { ZoneListItem } from '@repo/api-client';
import { ServerPagination } from '@repo/domain-ui/components/server-pagination';
import { usePagination } from '@repo/domain-ui/hooks/use-pagination';
import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Warehouse } from 'lucide-react';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

const columns: ColumnDef<ZoneListItem>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    size: 260,
    cell: ({ row }) => <EntityChip kind="zone" id={row.original.id} label={row.original.name} />,
  },
  { id: 'deviceCount', accessorKey: 'deviceCount', header: 'Devices', size: 100 },
  { id: 'rackCount', accessorKey: 'rackCount', header: 'Racks', size: 100 },
];

export const Route = createFileRoute('/_app/dcim/regions/$regionId/zones')({
  staticData: { breadcrumb: 'Zones' },
  component: RegionZones,
});

function RegionZones() {
  const { regionId } = Route.useParams();
  const { page, pageSize, setPage, setPageSize } = usePagination({ defaultPageSize: 20 });
  const panel = useUrlPanel();

  const { data, isPending } = tsr.getZones.useQuery({
    queryKey: ['zones', 'region', regionId, page, pageSize],
    queryData: { query: { regionId, page, pageSize } },
    placeholderData: keepPreviousData,
  });
  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Warehouse className="h-5 w-5" />
          Zones
        </CardTitle>
        <CardDescription>Zones assigned to this region by their primary address.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <DataTable
          columns={columns}
          data={rows}
          emptyMessage={isPending ? 'Loading…' : 'No zones in this region'}
          onRowClick={(row) => panel.openPanel(row.id)}
        />
        {meta && meta.totalPages > 1 && (
          <ServerPagination meta={meta} onPageChange={setPage} pageSize={pageSize} onPageSizeChange={setPageSize} />
        )}
      </CardContent>
      <EntityPanel
        kind="zone"
        id={panel.panelId}
        onClose={panel.closePanel}
        onStep={(delta) => panel.stepPanel(rows, delta)}
      />
    </Card>
  );
}
