import { DeviceStatusSchema } from '@repo/api-client';
import { DeviceStatusBadge } from '@repo/domain-ui/components/device-status-badge';
import { deviceModelHeight, deviceModelLabel, rackPlacementLabel } from '@repo/domain-ui/components/device-views';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { useServerTable, type ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { formatShortDateTime, uniqueNames } from '@repo/utils';
import { useMemo } from 'react';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { AddressChip, SummaryChip } from '~/components/summary-chips';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import type { DeviceRoleConfig, RoleDevice } from './device-roles';

const OPTION_QUERY = { query: { pageSize: 100 } };

function deviceColumns<D extends RoleDevice>(config: DeviceRoleConfig<D>): ServerColumnDef<D>[] {
  return [
    {
      id: 'name',
      header: 'Name',
      sortField: 'name',
      size: 220,
      enableHiding: false,
      cell: ({ row }) => (
        <EntityChip kind={config.kind} id={row.original.deviceId} label={row.original.nickname || row.original.name} />
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortField: 'status',
      size: 110,
      cell: ({ row }) => <DeviceStatusBadge status={row.original.status} />,
    },
    config.roleColumn,
    {
      id: 'model',
      header: 'Model',
      sortField: 'model',
      size: 200,
      breakpoint: 'tablet',
      cell: ({ row }) => {
        const model = row.original.deviceModel;
        return model ? <EntityChip kind="deviceModel" id={model.id} label={deviceModelLabel(model)} /> : <EmptyCell />;
      },
    },
    {
      id: 'zone',
      header: 'Zone',
      sortField: 'zone',
      size: 150,
      cell: ({ row }) => <SummaryChip kind="zone" summary={row.original.zone} />,
    },
    {
      id: 'rack',
      header: 'Rack',
      size: 220,
      breakpoint: 'tablet',
      cell: ({ row }) => {
        const placement = row.original.rackAssignment;
        if (!placement) return <EmptyCell />;
        return (
          <span className="inline-flex items-center gap-1.5">
            <EntityChip kind="rack" id={placement.rack.id} label={placement.rack.name} />
            <span className="text-text-muted font-mono text-xs">{rackPlacementLabel(placement)}</span>
          </span>
        );
      },
    },
    {
      id: 'primaryIp4',
      header: 'Primary IPv4',
      size: 160,
      breakpoint: 'desktop',
      cell: ({ row }) => <AddressChip summary={row.original.primaryIp4} />,
    },
    {
      id: 'tags',
      header: 'Tags',
      size: 160,
      breakpoint: 'desktop',
      cell: ({ row }) => <TagChips tags={row.original.tags} />,
    },
    {
      id: 'updatedAt',
      header: 'Updated',
      sortField: 'updatedAt',
      size: 140,
      breakpoint: 'desktop',
      cell: ({ row }) => formatShortDateTime(row.original.updatedAt),
    },
    {
      id: 'serial',
      header: 'Serial',
      size: 150,
      defaultHidden: true,
      cell: ({ row }) => row.original.serial || <EmptyCell />,
    },
    {
      id: 'assetTag',
      header: 'Asset tag',
      size: 120,
      defaultHidden: true,
      cell: ({ row }) => row.original.assetTag || <EmptyCell />,
    },
    {
      id: 'oobIp',
      header: 'OOB IP',
      size: 160,
      defaultHidden: true,
      cell: ({ row }) => <AddressChip summary={row.original.oobIp} />,
    },
    {
      id: 'primaryIp6',
      header: 'Primary IPv6',
      size: 200,
      defaultHidden: true,
      cell: ({ row }) => <AddressChip summary={row.original.primaryIp6} />,
    },
    {
      id: 'supplier',
      header: 'Supplier',
      size: 160,
      defaultHidden: true,
      cell: ({ row }) => <SummaryChip kind="organization" summary={row.original.supplier} />,
    },
    {
      id: 'height',
      header: 'Height',
      size: 80,
      defaultHidden: true,
      cell: ({ row }) => (row.original.deviceModel ? deviceModelHeight(row.original.deviceModel) : <EmptyCell />),
    },
    {
      id: 'description',
      header: 'Description',
      size: 240,
      defaultHidden: true,
      cell: ({ row }) => row.original.description || <EmptyCell />,
    },
  ];
}

function useDeviceFilterFields(extra: FilterFieldConfig[]): FilterFieldConfig[] {
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'filter-options'], queryData: OPTION_QUERY });
  const racks = tsr.listDcimRacks.useQuery({ queryKey: ['dcim-racks', 'filter-options'], queryData: OPTION_QUERY });
  return useMemo(
    () => [
      { field: 'zone', label: 'Zone', type: 'enum', options: uniqueNames(zones.data?.body.data) },
      {
        field: 'rack',
        label: 'Rack',
        type: 'enum',
        options: uniqueNames(racks.data?.status === 200 ? racks.data.body.data : undefined),
      },
      { field: 'model', label: 'Model', type: 'string' },
      { field: 'manufacturer', label: 'Manufacturer', type: 'string' },
      { field: 'status', label: 'Status', type: 'enum', options: [...DeviceStatusSchema.options] },
      { field: 'unracked', label: 'Unracked', type: 'enum', options: ['Yes', 'No'] },
      ...extra,
    ],
    [zones.data, racks.data, extra],
  );
}

/** One table for every per-role device list; the role is fixed by the page, so there is no Role filter. */
export function DeviceListTable<D extends RoleDevice>({
  config,
  decommissioned = false,
}: {
  config: DeviceRoleConfig<D>;
  decommissioned?: boolean;
}) {
  const columns = useMemo(() => deviceColumns(config), [config]);
  const filterFields = useDeviceFilterFields(config.extraFilterFields);
  const table = useServerTable<D>({
    name: `dcim-${config.listKey}-${decommissioned ? 'decommissioned' : 'active'}`,
    columns,
    filterFields,
  });
  const tagId = useTagIdParam();
  const { rows, meta, isPending, isLoading, isFetching } = config.useList({
    ...table.query,
    tagId: tagId.length ? tagId : undefined,
    decommissioned: decommissioned || undefined,
  });
  const panelRows = rows.map((row) => ({ id: row.deviceId }));

  return (
    <>
      <Card>
        <CardContent>
          <ServerDataTable
            table={table}
            data={rows}
            meta={meta}
            isPending={isPending}
            isFetching={isFetching && !isLoading}
            searchPlaceholder="Search by name, serial, asset tag or description..."
            searchLabel={`Search ${config.plural.toLowerCase()}`}
            searchableFields={['Name', 'Nickname', 'Serial', 'Asset tag', 'Description']}
            emptyMessage={`No ${config.plural.toLowerCase()} found`}
            toolbar={<TableTagFilter objectType="DEVICE" updateSearch={table.updateSearch} />}
            onRowClick={(row) => table.openPanel(row.deviceId)}
          />
        </CardContent>
      </Card>
      <EntityPanel
        kind={config.kind}
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(panelRows, delta)}
      />
    </>
  );
}
