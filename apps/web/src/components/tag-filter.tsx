import { TagIdFilterSchema, type TagObjectTypeValue } from '@repo/api-client';
import { TableTagFilter as TableTagFilterView } from '@repo/domain-ui/components/table-tag-filter';
import type { UpdateSearch } from '@repo/domain-ui/components/url-filter';
import { useLocation } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

/** `?tagId=` from the URL as a list, for the list query and the filter control. */
export function useTagIdParam(): string[] {
  const search: Record<string, unknown> = useLocation().search;
  return TagIdFilterSchema.safeParse(search.tagId).data ?? [];
}

/** Tag filter for a `ServerDataTable` toolbar: options are the tags used on `objectType`, with counts. */
export function TableTagFilter({
  objectType,
  updateSearch,
}: {
  objectType: TagObjectTypeValue;
  updateSearch: UpdateSearch;
}) {
  const selected = useTagIdParam();
  const { data } = tsr.listTagFilterOptions.useQuery({
    queryKey: ['tags', 'filter-options', objectType],
    queryData: { query: { objectType } },
  });
  return (
    <TableTagFilterView tags={data?.status === 200 ? data.body : []} selected={selected} updateSearch={updateSearch} />
  );
}
