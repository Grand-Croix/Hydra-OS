export interface OverlayNetworkRangeProvider {
  /** The overlay VPN's peer address range (CIDR), or null when the provider has none configured. */
  networkRange(): Promise<string | null>;
}

/** @experimental */
export class OverlayNetworkRangeRegistry {
  private static readonly providers = new Map<string, OverlayNetworkRangeProvider>();

  static register(name: string, provider: OverlayNetworkRangeProvider): void {
    this.providers.set(name, provider);
  }

  static resolve(name: string): OverlayNetworkRangeProvider | undefined {
    return this.providers.get(name);
  }

  static reset(): void {
    this.providers.clear();
  }
}
