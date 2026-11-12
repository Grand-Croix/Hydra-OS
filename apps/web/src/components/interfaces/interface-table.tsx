import {
  DcimInterfaceKindSchema,
  DcimInterfaceLinkTypeSchema,
  DcimInterfaceTypeSchema,
  SWITCH_FABRICS,
  SWITCH_ROLES,
  type DcimInterface,
} from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { enumFilter, textFilter, yesNoFilter } from '@repo/domain-ui/filter-fields';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { CableCell, ConnectionActions, FarEndCell } from '~/components/connection-card';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { usePortFilterFields } from '~/components/ports/port-filter-fields';
import { DeviceChip, SummaryChip } from '~/components/summary-chips';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import { EnabledBadge, IpAddressChips } from './interface-cells';
import { interfaceTypeLabel } from './interface-format';

const LIST_KEY = 'dcim-interfaces';

const INTERFACE_FILTERS = [
  enumFilter('fabric', 'Fabric', SWITCH_FABRICS),
  enumFilter('switchRole', 'Switch role', SWITCH_ROLES),
  textFilter('deviceModel', 'Device model'),
  enumFilter('kind', 'Kind', DcimInterfaceKindSchema.options),
  enumFilter('type', 'Type', DcimInterfaceTypeSchema.options),
  enumFilter('linkType', 'Link type', DcimInterfaceLinkTypeSchema.options),
  yesNoFilter('enabled', 'Enabled'),
  yesNoFilter('mgmtOnly', 'Mgmt only'),
  yesNoFilter('hasIp', 'Has IP'),
];

function interfaceColumns(onChanged: () => void): ServerColumnDef<DcimInterface>[] {
  return [
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Name',
      sortField: 'name',
      size: 140,
      cell: ({ row }) => <EntityChip kind="interface" id={row.original.id} label={row.original.name} />,
    },
    {
      id: 'device',
      header: 'Device',
      size: 200,
      cell: ({ row }) => <DeviceChip summary={row.original.device} />,
    },
    {
      id: 'enabled',
      accessorKey: 'enabled',
      header: 'Enabled',
      sortField: 'enabled',
      size: 100,
      breakpoint: 'tablet',
      cell: ({ row }) => <EnabledBadge enabled={row.original.enabled} />,
    },
    {
      id: 'type',
      accessorKey: 'type',
      header: 'Type',
      sortField: 'type',
      size: 90,
      cell: ({ row }) => interfaceTypeLabel(row.original.type) ?? <EmptyCell />,
    },
    {
      id: 'macAddress',
      accessorKey: 'macAddress',
      header: 'MAC',
      size: 150,
      breakpoint: 'desktop',
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.macAddress ?? <EmptyCell />}</span>,
    },
    {
      id: 'ipAddresses',
      header: 'IPs',
      size: 220,
      breakpoint: 'tablet',
      noTruncate: true,
      cell: ({ row }) => <IpAddressChips ips={row.original.ipAddresses} />,
    },
    {
      id: 'cable',
      header: 'Cable',
      size: 180,
      breakpoint: 'desktop',
      cell: ({ row }) => <CableCell connection={row.original} />,
    },
    {
      id: 'farEnd',
      header: 'Far end',
      size: 280,
      breakpoint: 'tablet',
      cell: ({ row }) => <FarEndCell connection={row.original} />,
    },
    {
      id: 'tags',
      header: 'Tags',
      size: 140,
      breakpoint: 'desktop',
      cell: ({ row }) => <TagChips tags={row.original.tags} />,
    },
    {
      id: 'lag',
      header: 'LAG',
      size: 120,
      defaultHidden: true,
      cell: ({ row }) => <SummaryChip kind="interface" summary={row.original.lag} />,
    },
    {
      id: 'parent',
      header: 'Parent',
      size: 120,
      defaultHidden: true,
      cell: ({ row }) => <SummaryChip kind="interface" summary={row.original.parent} />,
    },
    {
      id: 'mtu',
      accessorKey: 'mtu',
      header: 'MTU',
      sortField: 'mtu',
      size: 80,
      defaultHidden: true,
      cell: ({ row }) => row.original.mtu ?? <EmptyCell />,
    },
    {
      id: 'mode',
      accessorKey: 'mode',
      header: 'Mode',
      size: 90,
      defaultHidden: true,
      cell: ({ row }) => row.original.mode ?? <EmptyCell />,
    },
    {
      id: 'operstate',
      accessorKey: 'operstate',
      header: 'Link state',
      size: 100,
      defaultHidden: true,
      cell: ({ row }) => row.original.operstate ?? <EmptyCell />,
    },
    {
      id: 'lldpNeighbor',
      header: 'LLDP neighbor',
      size: 200,
      defaultHidden: true,
      cell: ({ row }) =>
        row.original.lldpNeighborName ? (
          `${row.original.lldpNeighborName}${row.original.lldpNeighborPort ? ` · ${row.original.lldpNeighborPort}` : ''}`
        ) : (
          <EmptyCell />
        ),
    },
    {
      id: 'description',
      accessorKey: 'description',
      header: 'Description',
      defaultHidden: true,
      cell: ({ row }) => row.original.description || <EmptyCell />,
    },
    {
      id: 'actions',
      header: '',
      size: 48,
      enableHiding: false,
      cell: ({ row }) => (
        <ConnectionActions
          port={{ type: 'INTERFACE', id: row.original.id, deviceId: row.original.deviceId }}
          connection={row.original}
          onChanged={onChanged}
          withTrace
        />
      ),
    },
  ];
}

interface InterfaceTableProps {
  /** Replaces the card when the unfiltered list is empty. */
  blankSlate?: ReactNode;
}

export function InterfaceTable({ blankSlate }: InterfaceTableProps) {
  const queryClient = useQueryClient();
  const filterFields = usePortFilterFields(INTERFACE_FILTERS);
  const columns = useMemo(
    () => interfaceColumns(() => void queryClient.invalidateQueries({ queryKey: [LIST_KEY] })),
    [queryClient],
  );
  const table = useServerTable<DcimInterface>({ name: 'dcim-interfaces', columns, filterFields });
  const tagId = useTagIdParam();
  const query = { ...table.query, tagId: tagId.length ? tagId : undefined };

  const { data, isPending, isLoading, isFetching } = tsr.listDcimInterfaces.useQuery({
    queryKey: [LIST_KEY, query],
    queryData: { query },
    placeholderData: keepPreviousData,
  });
  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const hasFilters = Boolean(table.search) || table.activeFilters.length > 0 || tagId.length > 0;
  const isBlankSlate = blankSlate && !isLoading && !isFetching && meta?.totalItems === 0 && !hasFilters;

  return (
    <>
      {isBlankSlate ? (
        blankSlate
      ) : (
        <Card>
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search interfaces..."
              searchLabel="Search interfaces"
              searchableFields={['Name', 'MAC', 'Description', 'GUID', 'LLDP neighbor', 'Device']}
              emptyMessage="No interfaces found"
              toolbar={<TableTagFilter objectType="INTERFACE" updateSearch={table.updateSearch} />}
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="interface"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}
