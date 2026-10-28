import type { Colocation } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { LinkChip } from '@repo/ui/components/link-chip';
import { formatShortDateTime } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';

const ColocationIcon = entityIcon('colocation');

function useColocationColumns(facilityId: string): ServerColumnDef<Colocation>[] {
  return useMemo(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Name',
        sortField: 'name',
        size: 240,
        cell: ({ row }) => (
          <LinkChip
            icon={ColocationIcon}
            label={row.original.name}
            to="/dcim/facilities/$facilityId/colocations/$colocationId"
            params={{ facilityId, colocationId: row.original.id }}
            onClick={(e) => e.stopPropagation()}
          />
        ),
      },
      { id: 'zoneCount', accessorKey: 'zoneCount', header: 'Zones', size: 90 },
      { id: 'contactCount', accessorKey: 'contactCount', header: 'Contacts', size: 100, breakpoint: 'tablet' },
      {
        id: 'notes',
        accessorKey: 'notes',
        header: 'Notes',
        breakpoint: 'desktop',
        defaultHidden: true,
        cell: ({ row }) => row.original.notes || <EmptyCell />,
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: 'Created',
        sortField: 'createdAt',
        size: 150,
        breakpoint: 'desktop',
        defaultHidden: true,
        cell: ({ row }) => formatShortDateTime(row.original.createdAt),
      },
    ],
    [facilityId],
  );
}

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/colocations/')({
  component: ColocationsTab,
});

function ColocationsTab() {
  const { facilityId } = Route.useParams();
  const { isInstanceOperator } = useIsInstanceOperator();
  const columns = useColocationColumns(facilityId);
  const table = useServerTable<Colocation>({ name: 'dcim-colocations', columns });

  const { data, isPending, isLoading, isFetching } = tsr.listColocations.useQuery({
    queryKey: ['colocations', facilityId, table.query],
    queryData: { params: { facilityId }, query: table.query },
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
                <ColocationIcon className="h-5 w-5" />
                Colocations
              </CardTitle>
              <CardDescription>Buildings or spaces in this facility; zones attach to a colocation.</CardDescription>
            </div>
            {isInstanceOperator && (
              <ButtonLink to="/dcim/facilities/$facilityId/colocations/create" params={{ facilityId }}>
                <Plus className="mr-2 h-4 w-4" />
                Add Colocation
              </ButtonLink>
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
            searchPlaceholder="Search colocations..."
            searchLabel="Search colocations"
            searchableFields={['Name']}
            emptyMessage="No colocations yet"
            onRowClick={(row) => table.openPanel(row.id)}
          />
        </CardContent>
      </Card>
      <EntityPanel
        kind="colocation"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
