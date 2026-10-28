import type { DcimCable, DcimCableEnd, EventLogEntry } from '@repo/api-client';
import { CableStatusBadge, NotTerminatedBadge } from '@repo/domain-ui/components/cable-badges';
import { withFirstPageNote } from '@repo/domain-ui/components/device-views';
import { RackElevationTables } from '@repo/domain-ui/components/rack-views';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { cn } from '@repo/ui/utils';
import { cableLabel, cableTypeLabel, formatShortDateTime } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import { Cable, History, Rows3 } from 'lucide-react';
import { useState } from 'react';
import { cableEndChips } from '~/components/cables/cable-cells';
import { DeviceInterfaces } from '~/components/device-interfaces';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { OutcomeBadge } from '~/components/event-log-badges';
import { DeviceChip } from '~/components/summary-chips';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { actionDisplay, actorDisplay } from '~/lib/event-log';
import { DevicePortsCard } from './device-ports-card';
import type { DeviceRoleConfig, RoleDevice } from './device-roles';

interface DeviceTabProps<D extends RoleDevice> {
  config: DeviceRoleConfig<D>;
  deviceId: string;
}

export function DeviceInterfacesTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  return (
    <DeviceInterfaces
      deviceId={deviceId}
      description={`Network interfaces of this ${config.label.toLowerCase()}, with their addresses and connections.`}
    />
  );
}

export function DeviceConsoleTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  const { item: device } = config.useItem(deviceId);
  if (!device) return null;
  return (
    <div className="space-y-4">
      {device.counts.consolePorts > 0 && (
        <DevicePortsCard kind="console" deviceId={deviceId} description="Serial console inputs of this device." />
      )}
      {device.counts.consoleServerPorts > 0 && (
        <DevicePortsCard
          kind="consoleServer"
          deviceId={deviceId}
          description="Console server ports this device offers to others."
        />
      )}
    </div>
  );
}

export function DevicePowerTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  const { item: device } = config.useItem(deviceId);
  if (!device) return null;
  return (
    <div className="space-y-4">
      {device.counts.powerPorts > 0 && (
        <DevicePortsCard kind="powerPort" deviceId={deviceId} description="Power inlets and the feed each one is on." />
      )}
      {device.counts.powerOutlets > 0 && (
        <DevicePortsCard
          kind="powerOutlet"
          deviceId={deviceId}
          title={config.kind === 'pdu' ? 'Outlets' : undefined}
          description="Outlets with the inlet and feed leg that power them."
        />
      )}
    </div>
  );
}

export function DeviceFrontRearTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  const { item: device } = config.useItem(deviceId);
  if (!device) return null;
  return (
    <div className="space-y-4">
      {device.counts.frontPorts > 0 && (
        <DevicePortsCard
          kind="frontPort"
          deviceId={deviceId}
          description="Front ports and the rear port each maps to."
        />
      )}
      {device.counts.rearPorts > 0 && (
        <DevicePortsCard kind="rearPort" deviceId={deviceId} description="Rear ports and their positions." />
      )}
    </div>
  );
}

/** The end on this device first, so the far end always reads in the same column. */
function orientEnds(cable: DcimCable, deviceId: string): [DcimCableEnd | null, DcimCableEnd | null] {
  return cable.bTermination?.device?.id === deviceId && cable.aTermination?.device?.id !== deviceId
    ? [cable.bTermination, cable.aTermination]
    : [cable.aTermination, cable.bTermination];
}

const endCell = (end: DcimCableEnd | null) => cableEndChips(end) ?? <NotTerminatedBadge />;

export function DeviceCablesTab<D extends RoleDevice>({ deviceId }: DeviceTabProps<D>) {
  const [panelId, setPanelId] = useState<string>();
  const { data, isPending } = tsr.listDcimCables.useQuery({
    queryKey: ['dcim-cables', 'device', deviceId],
    queryData: { query: { deviceId, pageSize: 100 } },
  });
  const body = data?.status === 200 ? data.body : undefined;
  const rows = body?.data ?? [];
  const index = rows.findIndex((row) => row.id === panelId);
  const columns: ColumnDef<DcimCable>[] = [
    {
      id: 'label',
      header: 'Label',
      cell: ({ row }) => <EntityChip kind="cable" id={row.original.id} label={cableLabel(row.original)} />,
    },
    { id: 'type', header: 'Type', cell: ({ row }) => cableTypeLabel(row.original.type) ?? <EmptyCell /> },
    { id: 'status', header: 'Status', cell: ({ row }) => <CableStatusBadge status={row.original.status} /> },
    { id: 'thisEnd', header: 'This end', cell: ({ row }) => endCell(orientEnds(row.original, deviceId)[0]) },
    { id: 'farEnd', header: 'Far end', cell: ({ row }) => endCell(orientEnds(row.original, deviceId)[1]) },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Cable className="h-5 w-5" />
          Cables
        </CardTitle>
        <CardDescription>
          {withFirstPageNote('Every cable with an end on this device.', rows.length, body?.meta.totalItems)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          columns={columns}
          data={rows}
          enablePagination
          defaultPageSize={25}
          emptyMessage={isPending ? 'Loading…' : 'No cables on this device'}
          onRowClick={(row) => setPanelId(row.id)}
        />
      </CardContent>
      <EntityPanel
        kind="cable"
        id={panelId}
        onClose={() => setPanelId(undefined)}
        onStep={(delta) => setPanelId(rows[index + delta]?.id ?? panelId)}
      />
    </Card>
  );
}

export function DeviceRackTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  const { item: device } = config.useItem(deviceId);
  const rack = device?.rackAssignment?.rack;
  const { data, isPending } = tsr.getDcimRackElevation.useQuery({
    queryKey: ['dcim-rack', rack?.id, 'elevation'],
    queryData: { params: { id: rack?.id ?? '' }, query: {} },
    enabled: Boolean(rack),
  });
  if (!rack) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Rows3 className="h-5 w-5" />
          Rack <EntityChip kind="rack" id={rack.id} label={rack.name} />
        </CardTitle>
        <CardDescription>Which device takes each unit; this device is highlighted.</CardDescription>
      </CardHeader>
      <CardContent>
        <RackElevationTables
          elevation={data?.status === 200 ? data.body : null}
          isPending={isPending}
          renderDevice={(unitDevice) => (
            <span
              key={unitDevice.id}
              className={cn(unitDevice.id === deviceId && 'ring-primary rounded-md ring-2 ring-offset-1')}
            >
              <DeviceChip summary={unitDevice} />
            </span>
          )}
        />
      </CardContent>
    </Card>
  );
}

const changelogColumns: ColumnDef<EventLogEntry>[] = [
  { id: 'when', header: 'When', cell: ({ row }) => formatShortDateTime(row.original.createdAt) },
  { id: 'action', header: 'Action', cell: ({ row }) => actionDisplay(row.original).verb },
  {
    id: 'actor',
    header: 'Actor',
    cell: ({ row }) => {
      const actor = actorDisplay(row.original);
      return (
        <span>
          {actor.primary}
          {actor.secondary && <span className="text-text-muted ml-1 text-xs">{actor.secondary}</span>}
        </span>
      );
    },
  },
  { id: 'outcome', header: 'Outcome', cell: ({ row }) => <OutcomeBadge outcome={row.original.outcome} /> },
];

export function DeviceChangelogTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  const { can } = usePermissions();
  const allowed = can('event-log', 'access');
  const { data, isPending } = tsr.listEventLog.useQuery({
    queryKey: ['event-log', 'device', deviceId],
    queryData: { query: { resource: 'device', targetId: deviceId, pageSize: 100 } },
    enabled: allowed,
    staleTime: 0,
  });
  const rows = data?.status === 200 ? data.body.data : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="h-5 w-5" />
          Changelog
        </CardTitle>
        <CardDescription>Every change made to this {config.label.toLowerCase()}, newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {allowed ? (
          <DataTable
            columns={changelogColumns}
            data={rows}
            enablePagination
            defaultPageSize={25}
            emptyMessage={isPending ? 'Loading…' : 'No changes recorded for this device'}
          />
        ) : (
          <p className="text-text-muted text-sm">You need event log access to see the changelog.</p>
        )}
      </CardContent>
    </Card>
  );
}

export function DeviceMetadataTab<D extends RoleDevice>({ config, deviceId }: DeviceTabProps<D>) {
  const { item: device } = config.useItem(deviceId);
  if (!device) return null;
  return (
    <MetadataFacts
      id={device.deviceId}
      createdAt={device.createdAt}
      updatedAt={device.updatedAt}
      deletedAt={device.deletedAt}
    />
  );
}
