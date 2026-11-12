import { DeviceRoleSchema } from '@repo/api-client';
import { deviceScopeFilterFields, portFilterFields } from '@repo/domain-ui/port-filter-fields';
import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { useMemo } from 'react';
import { useRackFilter, useZoneFilter } from '~/components/filter-fields';

export function useDeviceScopeFilterFields(): FilterFieldConfig[] {
  const zone = useZoneFilter();
  const rack = useRackFilter();
  return useMemo(() => deviceScopeFilterFields(zone, rack), [zone, rack]);
}

export function usePortFilterFields(kindFields: FilterFieldConfig[]): FilterFieldConfig[] {
  const zone = useZoneFilter();
  const rack = useRackFilter();
  return useMemo(
    () => portFilterFields({ zone, rack, roleOptions: DeviceRoleSchema.options, kindFields }),
    [zone, rack, kindFields],
  );
}
