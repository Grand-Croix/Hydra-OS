import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet } from '@tanstack/react-router';
import { Plus, Warehouse } from 'lucide-react';
import { useMemo } from 'react';
import { ZONE_GROUP_TABS } from '~/lib/listing-tabs';

import type { ZoneListItem } from '@repo/api-client';

import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';

import { ServerCommissionIcon } from '@repo/domain-ui/components/server-commission-icon';
import { formatZoneLocation } from '~/components/commission-servers-button';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

function useZoneFilterFields(): FilterFieldConfig[] {
  const regions = tsr.listRegions.useQuery({
    queryKey: ['regions', 'filter-options'],
    queryData: { query: { pageSize: 100 } },
  });
  return useMemo(
    () => [
      { field: 'name', label: 'Name', type: 'string' as const },
      {
        field: 'region',
        label: 'Region',
        type: 'enum' as const,
        options: regions.data?.status === 200 ? regions.data.body.data.map((region) => region.name) : undefined,
      },
    ],
    [regions.data],
  );
}

const columns: ServerColumnDef<ZoneListItem>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 200,
    cell: ({ row }) => <EntityChip kind="zone" id={row.original.id} label={row.original.name} />,
  },
  {
    id: 'region',
    header: 'Region',
    sortField: 'region',
    size: 160,
    cell: ({ row }) => <SummaryChip kind="region" summary={row.original.region} />,
  },
  {
    id: 'location',
    header: 'Location',
    cell: ({ row }) => formatZoneLocation(row.original) || <EmptyCell />,
  },
  { id: 'deviceCount', accessorKey: 'deviceCount', header: 'Devices', sortField: 'deviceCount', size: 90 },
  {
    id: 'rackCount',
    accessorKey: 'rackCount',
    header: 'Racks',
    sortField: 'rackCount',
    size: 80,
    breakpoint: 'tablet',
  },
  {
    id: 'timezone',
    header: 'Timezone',
    cell: ({ row }) => {
      const tz = row.original.primaryAddress?.timezone;
      if (!tz) return '-';
      return <span className="text-muted-foreground">{tz}</span>;
    },
    breakpoint: 'tablet',
  },
  {
    accessorKey: 'createdAt',
    header: 'Created',
    sortField: 'createdAt',
    cell: ({ row }) => {
      const date = row.original.createdAt;
      if (!date) return '-';
      return new Date(date).toLocaleDateString();
    },
    breakpoint: 'desktop',
  },
  {
    id: 'actions',
    header: '',
    size: 110,
    cell: ({ row }) => (
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          className="group h-7 min-w-[6rem] gap-1.5 px-2 text-xs whitespace-nowrap"
          asChild
        >
          <Link to="/dcim/zones/$zoneId/commission" params={{ zoneId: String(row.original.id) }}>
            <ServerCommissionIcon className="h-4 w-4" />
            Commission
          </Link>
        </Button>
      </div>
    ),
  },
];

export const Route = createFileRoute('/_app/dcim/zones/_list')({
  staticData: { breadcrumb: 'Zones' },
  component: ZonesPage,
});

function ZonesPage() {
  const filterFields = useZoneFilterFields();
  const table = useServerTable<ZoneListItem>({ name: 'dcim-zones', columns, filterFields });

  const {
    data: response,
    isPending,
    isLoading,
    isFetching,
  } = tsr.getZones.useQuery({
    queryKey: ['zones', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const zones = response?.status === 200 ? response.body.data : [];
  const meta = response?.status === 200 ? response.body.meta : undefined;

  const isBlankSlate =
    !isLoading && !isFetching && meta?.totalItems === 0 && !table.search && !table.activeFilters.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Zones"
        description="All zones across your organization, with their region and how many devices and racks each holds."
        actions={
          <Button className="flex items-center gap-2" asChild>
            <Link to="/dcim/zones/create">
              <Plus className="h-4 w-4" />
              Create Zone
            </Link>
          </Button>
        }
      >
        <ListingTabs tabs={ZONE_GROUP_TABS} />
      </PageHeader>
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Warehouse className="text-muted-foreground mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No zones created</h3>
            <p className="text-muted-foreground mb-6 max-w-sm text-center text-sm">
              Zones help organize your infrastructure.
            </p>
            <Button asChild>
              <Link to="/dcim/zones/create">Create Zone</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent>
            <ServerDataTable
              table={table}
              data={zones}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search zones..."
              searchLabel="Search zones"
              searchableFields={['Name']}
              emptyMessage="No zones found"
              onRowClick={(zone) => table.openPanel(zone.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="zone"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(zones, delta)}
      />
      <Outlet />
    </div>
  );
}
