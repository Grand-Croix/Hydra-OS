import { ServerSpecHelper } from '@repo/device-domain';
import { type CustomizationCatalog, emptyCustomizationCatalog, hydrateCustomizationCatalogs } from '@repo/layers';
import { getErrorMessage } from 'src/common/error-utils';
import { LoggerService } from 'src/logger/logger.service';
import type { DeploymentAggregate } from './types/deployments.types';

const MANY_ZONES_WARN_THRESHOLD = 20;

type CatalogAdapter = Parameters<typeof hydrateCustomizationCatalogs>[0][number] & { deploymentId: string };

export async function hydrateDeploymentCatalogs(
  aggregates: DeploymentAggregate[],
  logger: LoggerService,
): Promise<Map<string, CustomizationCatalog>> {
  const adapters = aggregates.map((aggregate): CatalogAdapter => {
    const device = aggregate.server.device;
    return {
      deploymentId: aggregate.id,
      gpus: device.gpus,
      server: { teeCapable: aggregate.server.teeCapable },
      architecture: ServerSpecHelper.hardwareSummary(device).architecture,
      zone: device.zoneId && device.zone ? { id: device.zoneId, layerBuildId: device.zone.layerBuildId } : null,
    };
  });

  const zoneCount = new Set(adapters.flatMap((a) => (a.zone ? [a.zone.id] : []))).size;
  if (zoneCount > MANY_ZONES_WARN_THRESHOLD) {
    logger.warn(`Hydrating customization catalogs across ${zoneCount} distinct zones for one deployment batch`);
  }

  try {
    await hydrateCustomizationCatalogs(adapters, {
      failSoftZoneResolution: true,
      onZoneResolutionError: (zoneId, error) =>
        logger.warn(`Failed to resolve layer build for zone ${zoneId}: ${getErrorMessage(error)}`),
    });
  } catch (error) {
    logger.error(`Failed to hydrate customization catalogs for deployments: ${getErrorMessage(error)}`);
    return new Map(adapters.map((a) => [a.deploymentId, emptyCustomizationCatalog()]));
  }

  return new Map(adapters.map((a) => [a.deploymentId, a.customizationCatalog ?? emptyCustomizationCatalog()]));
}
