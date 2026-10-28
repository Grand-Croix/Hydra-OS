// Process-wide singleton so host/plugin module load order doesn't matter; deliberately a registry, not a lifecycle gate — attach must complete BEFORE bridge provisioning, and gate deferral doesn't compose with billing's `provision.authorize`.

export interface ClusterAttachRequest {
  deploymentId: string;
  deviceId: string;
  organizationId: string;
  zoneId: string;
}

export interface ClusterAttachResult {
  clusterId: string;
  /** Set while the fabric write is still in flight: the host must not reach the bridge before the provider reports
   * `deployment.fabric_applied`; `deployment.fabric_failed` ends the provision instead. */
  pendingReason?: string;
}

export interface ClusterDetachRequest {
  deploymentId: string;
  deviceId: string;
  organizationId: string;
}

export interface ClusterNetworkProvider {
  readonly provider: string;
  attach(request: ClusterAttachRequest): Promise<ClusterAttachResult>;
  detach(request: ClusterDetachRequest): Promise<void>;
}

export class ClusterProviderRegistry {
  private static readonly providers = new Map<string, ClusterNetworkProvider>();

  static register(provider: ClusterNetworkProvider): void {
    this.providers.set(provider.provider, provider);
  }

  static resolve(name: string): ClusterNetworkProvider | undefined {
    return this.providers.get(name);
  }

  static list(): ClusterNetworkProvider[] {
    return [...this.providers.values()];
  }

  static reset(): void {
    this.providers.clear();
  }
}

// Kept apart from ClusterProviderRegistry on purpose: the host picks an SDN provider only when exactly one is
// registered, so an east-west fabric provider listed there would switch SDN cluster networking off.
export class EastWestProviderRegistry {
  private static readonly providers = new Map<string, ClusterNetworkProvider>();

  /** `eastWestNetworkType` is the zone's east-west type the provider serves, e.g. `INFINIBAND`. */
  static register(eastWestNetworkType: string, provider: ClusterNetworkProvider): void {
    this.providers.set(eastWestNetworkType, provider);
  }

  static resolve(eastWestNetworkType: string): ClusterNetworkProvider | undefined {
    return this.providers.get(eastWestNetworkType);
  }

  static isEmpty(): boolean {
    return this.providers.size === 0;
  }

  static reset(): void {
    this.providers.clear();
  }
}
