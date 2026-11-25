import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Cable, Crown, MoreHorizontal } from 'lucide-react';
import { useMemo } from 'react';

import type { ZoneControllerResponse } from '@repo/api-client';
import { ListingTabs } from '@repo/domain-ui/components/listing-tabs';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent } from '@repo/ui/components/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { PageHeader } from '@repo/ui/components/page-header';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import {
  capitalizeFirstLetter,
  getZoneControllerStatusBadgeVariant,
  getZoneControllerTypeBadgeVariant,
} from '@repo/utils';
import { deviceCoreColumns, useDeviceFilterFields } from '~/components/devices/device-list-table';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import { ZONE_GROUP_TABS } from '~/lib/listing-tabs';

const NO_EXTRA_FILTERS: FilterFieldConfig[] = [];
const core = deviceCoreColumns<ZoneControllerResponse>();

export const Route = createFileRoute('/_app/dcim/zctrls/')({
  component: ZctrlsPage,
});

function ZctrlsPage() {
  const filterFields = useDeviceFilterFields(NO_EXTRA_FILTERS);

  const zctrlColumns = useMemo(
    (): ServerColumnDef<ZoneControllerResponse>[] => [
      {
        accessorKey: 'name',
        header: 'Name',
        sortField: 'name',
        size: 220,
        enableHiding: false,
        cell: ({ row }) => <EntityChip kind="bridge" id={row.original.id} label={row.original.name} />,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        sortField: 'status',
        cell: ({ row }) => {
          const status = row.original.status;
          if (!status) return '-';
          return (
            <Badge variant={getZoneControllerStatusBadgeVariant(status)} className="w-full justify-center">
              {capitalizeFirstLetter(status)}
            </Badge>
          );
        },
      },
      {
        id: 'online',
        header: 'Online',
        cell: ({ row }) => (
          <div className="flex items-center justify-center gap-1.5">
            <Badge variant={row.original.online ? 'success' : 'destructive'} className="justify-center">
              {row.original.online ? 'Online' : 'Offline'}
            </Badge>
            {row.original.is_leader ? (
              <Badge variant="info" className="gap-1">
                <Crown className="h-3 w-3" />
                Leader
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: 'type',
        header: 'Type',
        cell: ({ row }) => {
          const type = row.original.type;
          if (!type) return '-';
          return (
            <Badge variant={getZoneControllerTypeBadgeVariant(type)} className="w-full justify-center">
              {capitalizeFirstLetter(type)}
            </Badge>
          );
        },
      },
      {
        id: 'interfaces',
        header: 'Interfaces',
        cell: ({ row }) => row.original.interfaces?.length ?? 0,
      },
      core.zone,
      core.model,
      core.rack,
      core.tags,
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to="/dcim/zctrls/$zctrlId" params={{ zctrlId: String(row.original.id) }} className="w-full">
                  View Zone Controller
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [],
  );

  const table = useServerTable<ZoneControllerResponse>({ name: 'dcim-zctrls', columns: zctrlColumns, filterFields });
  const tagId = useTagIdParam();
  const query = { ...table.query, tagId: tagId.length ? tagId : undefined };

  const {
    data: response,
    isPending,
    isLoading,
    isFetching,
  } = tsr.getZctrls.useQuery({
    queryKey: ['zctrls', query],
    queryData: { query },
    placeholderData: keepPreviousData,
  });

  const zctrls = response?.status === 200 ? response.body.data : [];
  const meta = response?.status === 200 ? response.body.meta : undefined;

  const isBlankSlate =
    !isLoading &&
    !isFetching &&
    meta?.totalItems === 0 &&
    !table.search &&
    !table.activeFilters.length &&
    !tagId.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Zone Controllers"
        description="Zone controllers connect the devices in each zone to the network."
      >
        <ListingTabs tabs={ZONE_GROUP_TABS} />
      </PageHeader>
      <Card>
        {isBlankSlate ? (
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Cable className="text-muted-foreground mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No zone controllers found</h3>
            <p className="text-muted-foreground mb-6 max-w-sm text-center text-sm">
              Zone controllers are used to connect devices to the network.
            </p>
          </CardContent>
        ) : (
          <CardContent>
            <ServerDataTable
              table={table}
              data={zctrls}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search zone controllers..."
              searchLabel="Search zone controllers"
              emptyMessage="No zone controllers found"
              toolbar={<TableTagFilter objectType="DEVICE" updateSearch={table.updateSearch} />}
              onRowClick={(zctrl) => table.openPanel(zctrl.id)}
            />
          </CardContent>
        )}
      </Card>
      <EntityPanel
        kind="bridge"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(zctrls, delta)}
      />
    </div>
  );
}
