import type { TagFilterOption } from '@repo/api-client';
import { TagFilter } from '@repo/ui/components/tag-filter';
import type { UpdateSearch } from '../filter-fields';

// An org tag and a global tag may share a name; pickers and chips mark the global one.
export function tagOptionLabel(tag: { name: string; organizationId: string | null }): string {
  return tag.organizationId === null ? `${tag.name} (global)` : tag.name;
}

interface TableTagFilterProps {
  tags: TagFilterOption[];
  selected: string[];
  updateSearch: UpdateSearch;
}

/** Tag filter for a `ServerDataTable` toolbar: `?tagId=` in the URL; each app passes its filter options. */
export function TableTagFilter({ tags, selected, updateSearch }: TableTagFilterProps) {
  return (
    <TagFilter
      options={tags.map((tag) => ({
        id: tag.id,
        name: tagOptionLabel(tag),
        color: tag.color,
        count: tag.count,
      }))}
      selected={selected}
      onChange={(next) => updateSearch((prev) => ({ ...prev, tagId: next.length ? next : undefined, page: undefined }))}
    />
  );
}
