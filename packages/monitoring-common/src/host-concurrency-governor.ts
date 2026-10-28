import { AsyncSemaphore } from '@repo/utils';

export type ProbeTransport = 'redfish' | 'ipmi';

export interface HostConcurrencyLimits {
  readonly redfish: number;
  readonly ipmi: number;
}

interface HostSemaphores {
  readonly redfish: AsyncSemaphore;
  readonly ipmi: AsyncSemaphore;
}

// Per-BMC concurrency cap, separate per transport, shared across every in-flight scrape of a
// host — so overlapping tiered intervals can't storm a BMC. IPMI is near-serial (default 1).
export class HostConcurrencyGovernor {
  private readonly hosts = new Map<string, HostSemaphores>();
  private readonly redfishPermits: number;
  private readonly ipmiPermits: number;

  constructor(limits: HostConcurrencyLimits) {
    this.redfishPermits = Math.max(1, limits.redfish);
    this.ipmiPermits = Math.max(1, limits.ipmi);
  }

  run<T>(hostKey: string, transport: ProbeTransport, fn: () => Promise<T>): Promise<T> {
    return this.semaphoreFor(hostKey)[transport].run(fn);
  }

  private semaphoreFor(hostKey: string): HostSemaphores {
    // Entries persist for the process lifetime; the key set is bounded by the devices this bridge owns.
    let entry = this.hosts.get(hostKey);
    if (entry === undefined) {
      entry = {
        redfish: new AsyncSemaphore(this.redfishPermits),
        ipmi: new AsyncSemaphore(this.ipmiPermits),
      };
      this.hosts.set(hostKey, entry);
    }
    return entry;
  }
}
