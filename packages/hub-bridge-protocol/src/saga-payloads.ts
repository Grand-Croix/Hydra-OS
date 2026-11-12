import type { ZodTypeAny } from 'zod';

import type { CoreSagaName } from './saga-names.js';

export const BRIDGE_OWNED = 'bridgeOwned';

export type CoreSagaPayloadSchema = ZodTypeAny | typeof BRIDGE_OWNED;

export type CoreSagaPayloadSchemas = Readonly<Partial<Record<string, CoreSagaPayloadSchema>>>;

// 'bridgeOwned': the schema still lives beside the bridge saga, so the hub enqueues the payload unparsed
export const CORE_SAGA_PAYLOAD_SCHEMAS = {
  bmc_reset: BRIDGE_OWNED,
  commission: BRIDGE_OWNED,
  deprovision: BRIDGE_OWNED,
  device_health_check: BRIDGE_OWNED,
  enrich_via_pxe: BRIDGE_OWNED,
  gpu_validation: BRIDGE_OWNED,
  inventory_collection: BRIDGE_OWNED,
  network_scan: BRIDGE_OWNED,
  power_off: BRIDGE_OWNED,
  power_on: BRIDGE_OWNED,
  power_status: BRIDGE_OWNED,
  provision: BRIDGE_OWNED,
  reboot: BRIDGE_OWNED,
  redfish: BRIDGE_OWNED,
  secret_reveal: BRIDGE_OWNED,
  sol: BRIDGE_OWNED,
  sync: BRIDGE_OWNED,
} as const satisfies Record<CoreSagaName, CoreSagaPayloadSchema>;

export class CoreSagaPayloadRefused extends Error {
  constructor(
    readonly sagaName: string,
    detail: string,
  ) {
    super(`Refused to enqueue saga '${sagaName}': ${detail}`);
    this.name = 'CoreSagaPayloadRefused';
  }
}

export function validateCoreSagaPayload(
  sagaName: string,
  payload: unknown,
  schemas: CoreSagaPayloadSchemas = CORE_SAGA_PAYLOAD_SCHEMAS,
): void {
  const schema = Object.hasOwn(schemas, sagaName) ? schemas[sagaName] : undefined;
  if (schema === undefined || schema === BRIDGE_OWNED) return;
  const result = schema.safeParse(payload);
  if (!result.success) throw new CoreSagaPayloadRefused(sagaName, result.error.message);
}
