import type { ColocationZone } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus, Unlink, Warehouse } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { AttachZoneDialog } from './-attach-zone-dialog';
import { DetachZoneDialog } from './-detach-zone-dialog';

function useColocationZoneColumns(
  onDetach: ((zone: ColocationZone) => void) | null,
): ServerColumnDef<ColocationZone>[] {
  return useMemo(() => {
    const columns: ServerColumnDef<ColocationZone>[] = [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Zone',
        sortField: 'name',
        size: 260,
        cell: ({ row }) => <EntityChip kind="zone" id={row.original.id} label={row.original.name} />,
      },
      { id: 'deviceCount', accessorKey: 'deviceCount', header: 'Devices', size: 100 },
      { id: 'rackCount', accessorKey: 'rackCount', header: 'Racks', size: 100 },
    ];
    if (onDetach) {
      columns.push({
        id: 'actions',
        header: '',
        size: 48,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Detach ${row.original.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onDetach(row.original);
            }}
          >
            <Unlink className="h-4 w-4" />
          </Button>
        ),
      });
    }
    return columns;
  }, [onDetach]);
}

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/$colocationId/')({
  component: ColocationZonesTab,
});

function ColocationZonesTab() {
  const { facilityId, colocationId } = Route.useParams();
  const { isInstanceOperator } = useIsInstanceOperator();
  const [attachOpen, setAttachOpen] = useState(false);
  const [detachTarget, setDetachTarget] = useState<ColocationZone | null>(null);
  const columns = useColocationZoneColumns(isInstanceOperator ? setDetachTarget : null);
  const table = useServerTable<ColocationZone>({ name: 'dcim-colocation-zones', columns });

  const { data, isPending, isLoading, isFetching } = tsr.listColocationZones.useQuery({
    queryKey: ['colocation-zones', colocationId, table.query],
    queryData: { params: { facilityId, colocationId }, query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <CardTitle className="flex items-center gap-2">
                <Warehouse className="h-5 w-5" />
                Attached Zones
              </CardTitle>
              <CardDescription>Your zones hosted in this colocation.</CardDescription>
            </div>
            {isInstanceOperator && (
              <Button onClick={() => setAttachOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Attach Zone
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <ServerDataTable
            table={table}
            data={rows}
            meta={meta}
            isPending={isPending}
            isFetching={isFetching && !isLoading}
            searchPlaceholder="Search zones..."
            searchLabel="Search attached zones"
            searchableFields={['Name']}
            emptyMessage="No zones attached to this colocation"
            onRowClick={(row) => table.openPanel(row.id)}
          />
        </CardContent>
      </Card>
      <EntityPanel
        kind="zone"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />

      {attachOpen && (
        <AttachZoneDialog facilityId={facilityId} colocationId={colocationId} onClose={() => setAttachOpen(false)} />
      )}
      {detachTarget && (
        <DetachZoneDialog
          facilityId={facilityId}
          colocationId={colocationId}
          zone={detachTarget}
          onClose={() => setDetachTarget(null)}
        />
      )}
    </>
  );
}
