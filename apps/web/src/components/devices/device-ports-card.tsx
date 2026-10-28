import { withFirstPageNote } from '@repo/domain-ui/components/device-views';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { PORT_KINDS, type BasePortRow, type PortKind, type PortKindConfig } from '~/components/ports/port-kinds';
import { portColumns } from '~/components/ports/port-list';

// The shared port pages filter through URL params; a tab can stack several port cards, so these keep their own state.
const DEVICE_PORTS_PAGE = { page: 1, pageSize: 100 };
const DEVICE_SCOPED_COLUMNS = new Set(['device', 'tags', 'description']);

interface DevicePortsCardProps<K extends PortKind> {
  kind: K;
  deviceId: string;
  title?: string;
  description: string;
}

export function DevicePortsCard<K extends PortKind>({ kind, ...props }: DevicePortsCardProps<K>) {
  return <DevicePortsCardView config={PORT_KINDS[kind]} {...props} />;
}

function DevicePortsCardView<Row extends BasePortRow>({
  config,
  deviceId,
  title = config.plural,
  description,
}: Omit<DevicePortsCardProps<PortKind>, 'kind'> & { config: PortKindConfig<Row> }) {
  const queryClient = useQueryClient();
  const [panelId, setPanelId] = useState<string>();
  const columns = useMemo(
    () =>
      portColumns(config, () => void queryClient.invalidateQueries({ queryKey: [config.listKey] })).filter(
        (column) => !DEVICE_SCOPED_COLUMNS.has(column.id ?? ''),
      ),
    [config, queryClient],
  );
  const { rows, meta, isPending } = config.useList({ ...DEVICE_PORTS_PAGE, deviceId });
  const Icon = entityIcon(config.entityKind);
  const index = rows.findIndex((row) => row.id === panelId);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="h-5 w-5" />
          {title}
        </CardTitle>
        <CardDescription>{withFirstPageNote(description, rows.length, meta?.totalItems)}</CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          columns={columns}
          data={rows}
          enablePagination
          defaultPageSize={25}
          emptyMessage={isPending ? 'Loading…' : `No ${config.plural.toLowerCase()} on this device`}
          onRowClick={(row) => setPanelId(row.id)}
        />
      </CardContent>
      <EntityPanel
        kind={config.entityKind}
        id={panelId}
        onClose={() => setPanelId(undefined)}
        onStep={(delta) => setPanelId(rows[index + delta]?.id ?? panelId)}
      />
    </Card>
  );
}
