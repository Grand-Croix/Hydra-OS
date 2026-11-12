import type { FilterFieldConfig } from '@repo/ui/hooks/use-filters';
import { enumFilter, textFilter, yesNoFilter } from './filter-fields';

const CABLE_STATE_FILTERS = [
  yesNoFilter('cabled', 'Cabled'),
  yesNoFilter('connected', 'Connected'),
  yesNoFilter('occupied', 'Occupied'),
];

export function deviceScopeFilterFields(zone: FilterFieldConfig, rack: FilterFieldConfig): FilterFieldConfig[] {
  return [zone, rack, textFilter('device', 'Device')];
}

export function portFilterFields({
  zone,
  rack,
  roleOptions,
  kindFields,
}: {
  zone: FilterFieldConfig;
  rack: FilterFieldConfig;
  roleOptions: readonly string[];
  kindFields: FilterFieldConfig[];
}): FilterFieldConfig[] {
  return [
    ...deviceScopeFilterFields(zone, rack),
    enumFilter('deviceRole', 'Device role', roleOptions),
    ...kindFields,
    ...CABLE_STATE_FILTERS,
  ];
}
