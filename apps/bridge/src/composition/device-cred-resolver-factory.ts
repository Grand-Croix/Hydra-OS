import type { ActiveDevicesCache } from '../monitoring/common/active-devices.service.js';
import {
  AtomBmcCredentialsLookup,
  StaticBmcCredentialsLookup,
  type BmcCredentialsLookup,
  type BmcSecretSource,
} from '../monitoring/common/bmc-credentials-lookup.service.js';
import { DeviceCredentialResolver } from '../monitoring/common/device-credential-resolver.service.js';

import { getBmcSecretSourceOrThrow } from './bmc-secret-source-holder.js';

export class BmcCredentialsCacheUnwiredError extends Error {
  constructor() {
    super(
      'BRIDGE_ORCHESTRATOR_ENABLED=true requires a BMC credentials cache factory; ' +
        'supply one to buildDeviceCredentialResolverFactory via the deviceCredentialResolver ' +
        'slot in composition/startup-args.ts. Without it, device_id-only IPMI/Redfish requests ' +
        'silently fail in production.',
    );
    this.name = 'BmcCredentialsCacheUnwiredError';
  }
}

function orchestratorEnabled(env: NodeJS.ProcessEnv): boolean {
  return (env.BRIDGE_ORCHESTRATOR_ENABLED ?? '').trim().toLowerCase() === 'true';
}

export type DeviceCredentialResolverCache = ActiveDevicesCache;

export interface DeviceCredentialResolverFactoryOptions {
  cacheFactory?: () => DeviceCredentialResolverCache;
  secretSourceFactory?: () => BmcSecretSource;
  env?: NodeJS.ProcessEnv;
  jobId?: string;
}

export function buildDeviceCredentialResolverFactory(
  options: DeviceCredentialResolverFactoryOptions = {},
): () => DeviceCredentialResolver {
  const { cacheFactory, secretSourceFactory = getBmcSecretSourceOrThrow, env = process.env, jobId = '' } = options;

  if (cacheFactory === undefined && orchestratorEnabled(env)) {
    throw new BmcCredentialsCacheUnwiredError();
  }

  const ttlSeconds = Number(env.MONITORING_CRED_CACHE_TTL_SECONDS);
  const ttlMs = Number.isFinite(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds * 1000 : undefined;

  return (): DeviceCredentialResolver => {
    const cache = cacheFactory?.();
    const primary: BmcCredentialsLookup =
      cache !== undefined
        ? new AtomBmcCredentialsLookup(secretSourceFactory, cache, jobId)
        : new StaticBmcCredentialsLookup({});
    // The same cache backs private/public address resolution, which reads the device
    // blob rather than the credential chain.
    return new DeviceCredentialResolver(primary, cache ?? null, { ttlMs });
  };
}
