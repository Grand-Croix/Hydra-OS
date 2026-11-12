import { type contract } from '@repo/api-client';
import { type ClientInferResponseBody } from '@ts-rest/core';

export type BindingRow = NonNullable<
  ClientInferResponseBody<typeof contract.getEnabledPlugins, 200>['bindings']
>[number];

export function droppedByBinding(pluginId: string, slot: string, bindings: readonly BindingRow[] | undefined): boolean {
  if (bindings === undefined) return false;
  return bindings.some(
    (row) => row.slots.includes(slot) && row.candidates.includes(pluginId) && row.provider !== pluginId,
  );
}
