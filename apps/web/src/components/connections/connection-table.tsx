import type { ConnectionListQuery, ConsoleConnection, InterfaceConnection, PowerConnection } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { type ServerColumnDef, useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Card, CardContent } from '@repo/ui/components/card';
import { keepPreviousData } from '@tanstack/react-query';
import { EntityPanel } from '~/components/entity-panel';
import { DeviceScopeFilters, usePortFilters } from '~/components/ports/port-filters';
import type { PortPage } from '~/components/ports/port-kinds';
import { tsr } from '~/lib/api';
import { consoleConnectionColumns, interfaceConnectionColumns, powerConnectionColumns } from './connection-columns';

const CONNECTIONS_KEY = 'dcim-connections';

type UseConnections<T> = (query: ConnectionListQuery) => PortPage<T>;

const useInterfaceConnections: UseConnections<InterfaceConnection> = (query) => {
  const result = tsr.listDcimInterfaceConnections.useQuery({
    queryKey: [CONNECTIONS_KEY, 'interface', query],
    queryData: { query },
    placeholderData: keepPreviousData,
  });
  const body = result.data?.status === 200 ? result.data.body : undefined;
  return { ...result, rows: body?.data ?? [], meta: body?.meta };
};

const useConsoleConnections: UseConnections<ConsoleConnection> = (query) => {
  const result = tsr.listDcimConsoleConnections.useQuery({
    queryKey: [CONNECTIONS_KEY, 'console', query],
    queryData: { query },
    placeholderData: keepPreviousData,
  });
  const body = result.data?.status === 200 ? result.data.body : undefined;
  return { ...result, rows: body?.data ?? [], meta: body?.meta };
};

const usePowerConnections: UseConnections<PowerConnection> = (query) => {
  const result = tsr.listDcimPowerConnections.useQuery({
    queryKey: [CONNECTIONS_KEY, 'power', query],
    queryData: { query },
    placeholderData: keepPreviousData,
  });
  const body = result.data?.status === 200 ? result.data.body : undefined;
  return { ...result, rows: body?.data ?? [], meta: body?.meta };
};

interface ConnectionTableProps<T> {
  name: string;
  noun: string;
  columns: ServerColumnDef<T>[];
  useConnections: UseConnections<T>;
}

/** Cables that join one pair of port kinds; the row opens the cable's side panel. */
function ConnectionTable<T extends { id: string }>({ name, noun, columns, useConnections }: ConnectionTableProps<T>) {
  const table = useServerTable<T>({ name, columns });
  const { zoneId, rackId, deviceId } = usePortFilters();
  const { rows, meta, isPending, isLoading, isFetching } = useConnections({
    ...table.query,
    zoneId,
    rackId,
    deviceId,
  });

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
            searchPlaceholder="Search by cable label, description or device..."
            searchLabel={`Search ${noun}`}
            searchableFields={['Cable label', 'Cable description', 'Device on either end']}
            emptyMessage={`No ${noun} found`}
            toolbar={<DeviceScopeFilters filters={{ zoneId, rackId, deviceId }} updateSearch={table.updateSearch} />}
            onRowClick={(row) => table.openPanel(row.id)}
          />
        </CardContent>
      </Card>
      <EntityPanel
        kind="cable"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </>
  );
}

export function InterfaceConnectionTable() {
  return (
    <ConnectionTable
      name="connections-interfaces"
      noun="interface connections"
      columns={interfaceConnectionColumns}
      useConnections={useInterfaceConnections}
    />
  );
}

export function ConsoleConnectionTable() {
  return (
    <ConnectionTable
      name="connections-console"
      noun="console connections"
      columns={consoleConnectionColumns}
      useConnections={useConsoleConnections}
    />
  );
}

export function PowerConnectionTable() {
  return (
    <ConnectionTable
      name="connections-power"
      noun="power connections"
      columns={powerConnectionColumns}
      useConnections={usePowerConnections}
    />
  );
}
