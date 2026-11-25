import { networkInterfaces } from 'node:os';

import { logError } from '../logger/logger.service';

import type { ActiveZctrlIpsProvider } from './netplan-to-kernel-params.service';

export function getLocalIpv4Addresses(): string[] {
  const ips: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4') continue;
      ips.push(entry.address);
    }
  }
  return ips;
}

export function createDefaultActiveZctrlIpsProvider(
  discover: () => string[] = getLocalIpv4Addresses,
): ActiveZctrlIpsProvider {
  return {
    async getActiveZctrlIps(jobId: string): Promise<string[]> {
      try {
        return discover();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await logError(`Failed to get active zone controller IPs: ${message}`, { jobId });
        return [];
      }
    },
  };
}
