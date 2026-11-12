import type { TagWithCounts } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import { TAG_OBJECT_TYPES, TagCountCell } from '@repo/domain-ui/components/tag-counts';
import { enumFilter } from '@repo/domain-ui/filter-fields';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { PageHeader } from '@repo/ui/components/page-header';
import { TagChip } from '@repo/ui/components/tag-chip';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';
import { entityIcon } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

const TagIcon = entityIcon('tag');
const filterFields = [enumFilter('objectType', 'Object type', TAG_OBJECT_TYPES)];

const columns: ServerColumnDef<TagWithCounts>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Name',
    sortField: 'name',
    size: 240,
    cell: ({ row }) => (
      <TagChip
        to="/tags/$tagId"
        params={{ tagId: row.original.id }}
        name={row.original.name}
        color={row.original.color}
      />
    ),
  },
  {
    id: 'color',
    accessorKey: 'color',
    header: 'Color',
    size: 140,
    breakpoint: 'tablet',
    cell: ({ row }) => (row.original.color ? <ColorSwatch color={row.original.color} /> : <EmptyCell />),
  },
  {
    id: 'description',
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description || <EmptyCell />,
  },
  {
    id: 'assigned',
    header: 'Assigned',
    size: 110,
    cell: ({ row }) => <TagCountCell counts={row.original.counts} />,
  },
  {
    id: 'scope',
    header: 'Scope',
    size: 110,
    breakpoint: 'desktop',
    defaultHidden: true,
    cell: ({ row }) => (row.original.organizationId === null ? 'Global' : 'Organization'),
  },
];

export const Route = createFileRoute('/_app/tags/')({
  component: TagsPage,
});

function TagsPage() {
  useDocumentTitle('Tags');
  const table = useServerTable<TagWithCounts>({ name: 'tags', columns, filterFields });

  const { data, isPending, isLoading, isFetching } = tsr.listTags.useQuery({
    queryKey: ['tags', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = data?.status === 200 ? data.body.data : [];
  const meta = data?.status === 200 ? data.body.meta : undefined;
  const isBlankSlate =
    !isLoading && !isFetching && meta?.totalItems === 0 && !table.search && table.activeFilters.length === 0;

  const createButton = (
    <ButtonLink to="/tags/create">
      <Plus className="mr-2 h-4 w-4" />
      Create Tag
    </ButtonLink>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tags"
        description="Labels shared across devices, interfaces, IPAM objects, zones and clusters."
        actions={createButton}
      />
      {isBlankSlate ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <TagIcon className="text-text-muted mb-4 h-12 w-12" />
            <h3 className="mb-2 text-lg font-semibold">No tags yet</h3>
            <p className="text-text-muted mb-6 max-w-sm text-center text-sm">
              Tags mark fabric, management kind or cabling progress on any object; create the first one to start
              labelling.
            </p>
            {createButton}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent>
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isLoading}
              searchPlaceholder="Search tags..."
              searchLabel="Search tags"
              searchableFields={['Name', 'Slug', 'Description']}
              emptyMessage="No tags found"
              onRowClick={(row) => table.openPanel(row.id)}
            />
          </CardContent>
        </Card>
      )}
      <EntityPanel
        kind="tag"
        id={table.panelId}
        onClose={table.closePanel}
        onStep={(delta) => table.stepPanel(rows, delta)}
      />
    </div>
  );
}
