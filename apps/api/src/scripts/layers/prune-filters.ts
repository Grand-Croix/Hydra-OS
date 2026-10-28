import { Prisma } from '@repo/database';

export function buildPrunableLayerFilter(keepSlugs: string[]): Prisma.LayerWhereInput {
  return {
    slug: { notIn: keepSlugs },
    deploymentLayers: { none: {} },
    baseDeployments: { none: {} },
    rescueDeployments: { none: {} },
    liveServers: { none: {} },
    liveZones: { none: {} },
    livePlatformDefaults: { none: {} },
  };
}

export function buildReferencedLayerFilter(keepSlugs: string[]): Prisma.LayerWhereInput {
  return {
    slug: { notIn: keepSlugs },
    OR: [
      { deploymentLayers: { some: {} } },
      { baseDeployments: { some: {} } },
      { rescueDeployments: { some: {} } },
      { liveServers: { some: {} } },
      { liveZones: { some: {} } },
      { livePlatformDefaults: { some: {} } },
    ],
  };
}
