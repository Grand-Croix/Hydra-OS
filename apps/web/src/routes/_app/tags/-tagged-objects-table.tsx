import type { TagObjectTypeValue, TaggedObject } from '@repo/api-client';
import { ServerPagination } from '@repo/domain-ui/components/server-pagination';
import {
  TAG_OBJECT_TYPE_KINDS,
  TAG_OBJECT_TYPE_LABELS,
  deviceKindForRole,
} from '@repo/domain-ui/components/tag-counts';
import { usePagination } from '@repo/domain-ui/hooks/use-pagination';
import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { DataTable } from '@repo/ui/components/data-table';
import { keepPreviousData } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip } from '~/components/entity-chip';
import { RowEntityPanel, hasPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

function objectKind(objectType: TagObjectTypeValue, object: TaggedObject) {
  return objectType === 'DEVICE' ? deviceKindForRole(object.device?.role) : TAG_OBJECT_TYPE_KINDS[objectType];
}

function objectColumn(objectType: TagObjectTypeValue): ColumnDef<TaggedObject> {
  return {
    id: 'object',
    header: TAG_OBJECT_TYPE_LABELS[objectType].singular,
    size: 280,
    cell: ({ row }) => (
      <EntityChip kind={objectKind(objectType, row.original)} id={row.original.objectId} label={row.original.name} />
    ),
  };
}

const deviceColumn: ColumnDef<TaggedObject> = {
  id: 'device',
  header: 'Device',
  size: 240,
  cell: ({ row }) => {
    const device = row.original.device;
    return device ? (
      <EntityChip kind={deviceKindForRole(device.role)} id={device.id} label={device.name} />
    ) : (
      <EmptyCell />
    );
  },
};

const zoneColumn: ColumnDef<TaggedObject> = {
  id: 'zone',
  header: 'Zone',
  size: 220,
  cell: ({ row }) => {
    const zone = row.original.zone;
    return zone ? <EntityChip kind="zone" id={zone.id} label={zone.name} /> : <EmptyCell />;
  },
};

const CONTEXT_COLUMNS: Partial<Record<TagObjectTypeValue, ColumnDef<TaggedObject>[]>> = {
  DEVICE: [zoneColumn],
  INTERFACE: [deviceColumn],
  CONSOLE_PORT: [deviceColumn],
  CONSOLE_SERVER_PORT: [deviceColumn],
  POWER_PORT: [deviceColumn],
  POWER_OUTLET: [deviceColumn],
  FRONT_PORT: [deviceColumn],
  REAR_PORT: [deviceColumn],
  PREFIX: [zoneColumn],
  IP_RANGE: [zoneColumn],
  CLUSTER: [zoneColumn],
  RACK: [zoneColumn],
};

/** One object type's tagged objects, paged through the URL like every other list. */
export function TaggedObjectsTable({ tagId, objectType }: { tagId: string; objectType: TagObjectTypeValue }) {
  const { page, pageSize, setPage, setPageSize } = usePagination({ defaultPageSize: 20 });
  const panel = useUrlPanel();

  const { data, isPending } = tsr.listTagAssignments.useQuery({
    queryKey: ['tag-assignments', tagId, objectType, page, pageSize],
    queryData: { params: { id: tagId }, query: { objectType, page, pageSize } },
    placeholderData: keepPreviousData,
  });
  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const columns = [objectColumn(objectType), ...(CONTEXT_COLUMNS[objectType] ?? [])];

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={rows}
        emptyMessage={isPending ? 'Loading…' : 'No objects'}
        onRowClick={(row) => hasPanel(objectKind(objectType, row)) && panel.openPanel(row.objectId)}
      />
      {meta && meta.totalPages > 1 && (
        <ServerPagination meta={meta} onPageChange={setPage} pageSize={pageSize} onPageSizeChange={setPageSize} />
      )}
      <RowEntityPanel
        rows={rows.map((row) => ({ id: row.objectId, kind: objectKind(objectType, row) }))}
        panel={panel}
      />
    </div>
  );
}
