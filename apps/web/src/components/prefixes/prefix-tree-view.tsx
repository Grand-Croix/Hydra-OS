import { FilterBuilder } from '@repo/ui/components/filter-builder';
import { useFilters } from '@repo/ui/hooks/use-filters';
import { tsr } from '~/lib/api';
import { usePrefixFilterFields } from './prefix-table';
import { PrefixTreeCard } from './prefix-tree-card';

const OPTION_QUERY = { query: { pageSize: 100 } };
const SCOPE_FIELDS = new Set(['vrf', 'zone']);

/** The prefix list as a hierarchy, scoped by the same VRF and zone filter pills as the table view. */
export function PrefixTreeView() {
  const fields = usePrefixFilterFields().filter((field) => SCOPE_FIELDS.has(field.field));
  const { activeFilters, addFilter, removeFilter, clearFilters } = useFilters({ fields });
  const vrfs = tsr.listVrfs.useQuery({ queryKey: ['vrfs', 'filter-options'], queryData: OPTION_QUERY });
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'filter-options'], queryData: OPTION_QUERY });

  const idOf = (field: string, rows: { id: string; name: string }[] | undefined) => {
    const name = activeFilters.find((filter) => filter.field === field && filter.operator === 'eq')?.value;
    return name ? rows?.find((row) => row.name === name)?.id : undefined;
  };
  const vrfId = idOf('vrf', vrfs.data?.body.data);
  const zoneId = idOf('zone', zones.data?.body.data);
  const scope = vrfId || zoneId ? { ...(vrfId ? { vrfId } : {}), ...(zoneId ? { zoneId } : {}) } : null;

  return (
    <PrefixTreeCard
      scope={scope}
      toolbar={
        <FilterBuilder
          fields={fields}
          activeFilters={activeFilters.filter((filter) => SCOPE_FIELDS.has(filter.field))}
          onAdd={addFilter}
          onRemove={removeFilter}
          onClear={clearFilters}
        />
      }
      emptyMessage={scope ? 'No prefixes in this scope.' : 'Filter by VRF or zone to see its prefix hierarchy.'}
    />
  );
}
