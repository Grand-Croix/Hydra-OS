import { AsyncSemaphore } from '@repo/utils';

export type ProbeTransport = 'redfish' | 'ipmi';

export interface HostConcurrencyLimits {
  readonly redfish: number;
  readonly ipmi: number;
}

interface HostSemaphores {
  readonly limits: HostConcurrencyLimits;
  readonly redfish: AsyncSemaphore;
  readonly ipmi: AsyncSemaphore;
}

// Per-BMC concurrency cap, separate per transport, shared across every in-flight scrape of a
// host — so overlapping tiered intervals can't storm a BMC. IPMI is near-serial (default 1).
export class HostConcurrencyGovernor {
  private readonly hosts = new Map<string, HostSemaphores>();

  // read per call so a zone change applies without a restart
  constructor(private readonly limits: () => HostConcurrencyLimits) {}

  run<T>(hostKey: string, transport: ProbeTransport, fn: () => Promise<T>): Promise<T> {
    return this.semaphoreFor(hostKey)[transport].run(fn);
  }

  private semaphoreFor(hostKey: string): HostSemaphores {
    // Entries persist for the process lifetime; the key set is bounded by the devices this zone controller owns.
    const limits = this.limits();
    let entry = this.hosts.get(hostKey);
    // on a limit change, calls already holding or awaiting the old permits finish on them
    if (entry === undefined || entry.limits.redfish !== limits.redfish || entry.limits.ipmi !== limits.ipmi) {
      entry = {
        limits,
        redfish: new AsyncSemaphore(Math.max(1, limits.redfish)),
        ipmi: new AsyncSemaphore(Math.max(1, limits.ipmi)),
      };
      this.hosts.set(hostKey, entry);
    }
    return entry;
  }
}
