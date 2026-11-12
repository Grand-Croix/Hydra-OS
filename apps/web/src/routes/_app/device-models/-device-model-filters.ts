import type { DeviceModel } from '@repo/api-client';

/** `filters` pill expression that opens a per-role device list on exactly this model. */
export function deviceModelListFilters(model: Pick<DeviceModel, 'manufacturer' | 'model'>): string {
  return `manufacturer:eq:${model.manufacturer.name}|model:eq:${model.model}`;
}
