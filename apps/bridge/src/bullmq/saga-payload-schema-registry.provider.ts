import { isPluginSagaName } from '@hydrahost/plugin-sdk';
import type { ZodSchema } from 'zod';

import { benchmarksSagaPayloadSchema } from '../benchmarks/benchmarks.schema';
import { inventoryCollectionSagaPayloadSchema } from '../collection/collection.schema';
import { commissionSagaPayloadSchema } from '../commission/commission.schema';
import { deprovisionSagaPayloadSchema } from '../deprovision/deprovision.schema';
import { deviceHealthCheckSagaPayloadSchema } from '../device-health-check/device-health-check.schema';
import { inferenceBenchmarksSagaPayloadSchema } from '../inference-benchmarks/inference-benchmarks.schema';
import { networkScanSagaPayloadSchema } from '../network-scan/network-scan.schema';
import { bmcResetSagaPayloadSchema } from '../power-ops/bmc-reset.schema';
import { powerOffSagaPayloadSchema } from '../power-ops/power-off.schema';
import { powerOnSagaPayloadSchema } from '../power-ops/power-on.schema';
import { powerStatusSagaPayloadSchema } from '../power-ops/power-status.schema';
import { rebootSagaPayloadSchema } from '../power-ops/reboot.schema';
import { provisionSagaPayloadSchema } from '../provision/provision.schema';
import { redfishSagaPayloadSchema } from '../redfish-workflow/redfish.schema';
import { solSagaPayloadSchema } from '../sol-workflow/sol.schema';
import { syncSagaPayloadSchema } from '../sync/sync.schema';

import type { SagaPayloadSchemaRegistry } from './saga-payload-validate';

export const SAGA_PAYLOAD_SCHEMA_REGISTRY = 'SAGA_PAYLOAD_SCHEMA_REGISTRY';

export const productionSagaPayloadSchemaRegistry: SagaPayloadSchemaRegistry = {
  benchmarks: benchmarksSagaPayloadSchema,
  bmc_reset: bmcResetSagaPayloadSchema,
  deprovision: deprovisionSagaPayloadSchema,
  device_health_check: deviceHealthCheckSagaPayloadSchema,
  inference_benchmarks: inferenceBenchmarksSagaPayloadSchema,
  inventory_collection: inventoryCollectionSagaPayloadSchema,
  network_scan: networkScanSagaPayloadSchema,
  commission: commissionSagaPayloadSchema,
  power_off: powerOffSagaPayloadSchema,
  power_on: powerOnSagaPayloadSchema,
  power_status: powerStatusSagaPayloadSchema,
  provision: provisionSagaPayloadSchema,
  reboot: rebootSagaPayloadSchema,
  redfish: redfishSagaPayloadSchema,
  sol: solSagaPayloadSchema,
  sync: syncSagaPayloadSchema,
};

// Workers read this at job time, so plugin schemas added during module init are visible before the first job.
export const sagaPayloadSchemaRegistry: Record<string, ZodSchema> = { ...productionSagaPayloadSchemaRegistry };

export function clearPluginSagaPayloadSchemas(): void {
  for (const name of Object.keys(sagaPayloadSchemaRegistry)) {
    if (!Object.hasOwn(productionSagaPayloadSchemaRegistry, name)) delete sagaPayloadSchemaRegistry[name];
  }
}

export function registerPluginSagaPayloadSchema(sagaName: string, schema: ZodSchema): void {
  if (!isPluginSagaName(sagaName)) {
    throw new Error(`Only a plugin saga can add a payload schema, got '${sagaName}'`);
  }
  if (Object.hasOwn(sagaPayloadSchemaRegistry, sagaName)) {
    throw new Error(`Payload schema for saga '${sagaName}' is already registered`);
  }
  sagaPayloadSchemaRegistry[sagaName] = schema;
}
