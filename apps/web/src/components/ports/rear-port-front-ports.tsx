import type { DcimFrontPort } from '@repo/api-client';
import { RelatedCard } from '@repo/domain-ui/components/related-card';
import { usePagination } from '@repo/domain-ui/hooks/use-pagination';
import { keepPreviousData } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { PanelTop } from 'lucide-react';
import { CableCell, FarEndCell } from '~/components/connection-card';
import { EntityChip } from '~/components/entity-chip';
import { tsr } from '~/lib/api';

const columns: ColumnDef<DcimFrontPort>[] = [
  {
    id: 'name',
    header: 'Name',
    size: 160,
    cell: ({ row }) => <EntityChip kind="frontPort" id={row.original.id} label={row.original.name} />,
  },
  { id: 'rearPortPosition', accessorKey: 'rearPortPosition', header: 'Position', size: 90 },
  { id: 'cable', header: 'Cable', size: 220, cell: ({ row }) => <CableCell connection={row.original} /> },
  { id: 'farEnd', header: 'Far end', size: 320, cell: ({ row }) => <FarEndCell connection={row.original} /> },
];

/** The front ports that pass through one rear port, in position order. */
export function RearPortFrontPorts({ rearPortId }: { rearPortId: string }) {
  const pagination = usePagination({ defaultPageSize: 25 });
  const { page, pageSize } = pagination;
  const { data, isPending } = tsr.listDcimFrontPorts.useQuery({
    queryKey: ['dcim-front-ports', 'rear-port', rearPortId, page, pageSize],
    queryData: { query: { rearPortId, page, pageSize, sort: 'rearPortPosition:asc' } },
    placeholderData: keepPreviousData,
  });

  return (
    <RelatedCard
      icon={PanelTop}
      title="Front ports"
      description="Front ports mapped onto this rear port, by position."
      emptyMessage="No front ports map onto this rear port"
      columns={columns}
      rows={data?.status === 200 ? data.body.data : []}
      meta={data?.status === 200 ? data.body.meta : undefined}
      isPending={isPending}
      pagination={pagination}
    />
  );
}
