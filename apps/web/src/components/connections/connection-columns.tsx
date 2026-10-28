import type {
  ConnectionCable,
  ConsoleConnection,
  DcimCableEnd,
  InterfaceConnection,
  PowerConnection,
} from '@repo/api-client';
import { CableStatusBadge } from '@repo/domain-ui/components/cable-badges';
import { FeedSideBadge } from '@repo/domain-ui/components/power';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { cableLabel } from '@repo/utils';
import { PortChip } from '~/components/cables/cable-cells';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { EndOwnerChip } from '~/components/summary-chips';

interface ConnectionRow {
  cable: ConnectionCable;
}

function endColumns<T>(
  key: string,
  headers: { device: string; port: string },
  end: (row: T) => DcimCableEnd | null,
): ServerColumnDef<T>[] {
  return [
    {
      id: `${key}Device`,
      header: headers.device,
      size: 180,
      cell: ({ row }) => <EndOwnerChip end={end(row.original)} />,
    },
    {
      id: `${key}Port`,
      header: headers.port,
      size: 160,
      cell: ({ row }) => {
        const port = end(row.original)?.port;
        return port ? <PortChip port={port} /> : <EmptyCell />;
      },
    },
  ];
}

function cableColumn<T extends ConnectionRow>(): ServerColumnDef<T> {
  return {
    id: 'cable',
    header: 'Cable',
    sortField: 'label',
    size: 150,
    cell: ({ row }) => <EntityChip kind="cable" id={row.original.cable.id} label={cableLabel(row.original.cable)} />,
  };
}

function statusColumn<T extends ConnectionRow>(): ServerColumnDef<T> {
  return {
    id: 'status',
    header: 'Status',
    sortField: 'status',
    size: 120,
    cell: ({ row }) => <CableStatusBadge status={row.original.cable.status} />,
  };
}

function pinFirst<T>([first, ...rest]: ServerColumnDef<T>[]): ServerColumnDef<T>[] {
  return [{ ...first, enableHiding: false }, ...rest];
}

export const interfaceConnectionColumns = pinFirst<InterfaceConnection>([
  ...endColumns<InterfaceConnection>('a', { device: 'Device A', port: 'Interface A' }, (row) => row.interfaceA),
  cableColumn(),
  ...endColumns<InterfaceConnection>('b', { device: 'Device B', port: 'Interface B' }, (row) => row.interfaceB),
  statusColumn(),
]);

export const consoleConnectionColumns = pinFirst<ConsoleConnection>([
  ...endColumns<ConsoleConnection>('port', { device: 'Device', port: 'Console port' }, (row) => row.consolePort),
  cableColumn(),
  ...endColumns<ConsoleConnection>(
    'server',
    { device: 'Console server', port: 'Console server port' },
    (row) => row.consoleServerPort,
  ),
  statusColumn(),
]);

export const powerConnectionColumns = pinFirst<PowerConnection>([
  ...endColumns<PowerConnection>('port', { device: 'Device', port: 'Power port' }, (row) => row.powerPort),
  {
    id: 'feedSide',
    header: 'Feed',
    size: 90,
    cell: ({ row }) => (row.original.feedSide ? <FeedSideBadge side={row.original.feedSide} /> : <EmptyCell />),
  },
  cableColumn(),
  ...endColumns<PowerConnection>('outlet', { device: 'PDU', port: 'Outlet' }, (row) => row.powerOutlet),
  statusColumn(),
]);
