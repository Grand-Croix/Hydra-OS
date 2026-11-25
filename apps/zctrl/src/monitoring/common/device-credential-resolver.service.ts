import type { BmcCredentials } from '../../common/bmc.types';
import {
  ADDRESS_FAMILY_IPMI,
  extractAddress,
  getCachedDeviceTelemetry,
  type ActiveDevicesCache,
} from './active-devices.service';

export interface BmcCredentialsLookup {
  get(deviceId: string): Promise<BmcCredentials | null>;
  /** IP-only resolution for credential-less paths (ICMP ping) — must succeed for devices with no sealed secret. */
  getIp?(deviceId: string): Promise<string | null>;
}

// Credentials rarely change, so a resolved entry stays until the BMC rejects it or the hub announces a change to
// the device; `ttlMs` is only set when an operator asks for expiry through MONITORING_CRED_CACHE_TTL_SECONDS.
export class DeviceCredentialResolver {
  private readonly cache = new Map<string, { creds: BmcCredentials; expiresAt: number }>();
  private lock: Promise<void> = Promise.resolve();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(
    private readonly lookup: BmcCredentialsLookup,
    private readonly deviceDataCache: ActiveDevicesCache | null = null,
    options: { ttlMs?: number; now?: () => number } = {},
  ) {
    this.ttlMs = options.ttlMs ?? Number.POSITIVE_INFINITY;
    this.now = options.now ?? (() => Date.now());
  }

  private getFresh(deviceId: string): BmcCredentials | undefined {
    const entry = this.cache.get(deviceId);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.cache.delete(deviceId);
      return undefined;
    }
    return entry.creds;
  }

  async resolve(deviceId: string): Promise<BmcCredentials | null> {
    const cached = this.getFresh(deviceId);
    if (cached !== undefined) {
      return cached;
    }
    return this.withLock(async () => {
      const reCached = this.getFresh(deviceId);
      if (reCached !== undefined) {
        return reCached;
      }
      const creds = await this.lookup.get(deviceId);
      if (creds !== null) {
        this.cache.set(deviceId, { creds, expiresAt: this.now() + this.ttlMs });
      }
      return creds;
    });
  }

  async resolveIp(deviceId: string): Promise<string | null> {
    if (this.lookup.getIp) {
      const ip = await this.lookup.getIp(deviceId);
      if (ip !== null) {
        return ip;
      }
    }
    const cached = this.getFresh(deviceId);
    if (cached !== undefined) {
      return cached.bmcIp;
    }
    const creds = await this.resolve(deviceId);
    return creds === null ? null : creds.bmcIp;
  }

  // ipmi routes through resolveIp (the credential chain / BMC address, the prior default); private
  // and public read the cached device blob instead — they are not credential-adjacent.
  async resolveAddress(deviceId: string, family: string): Promise<string | null> {
    if (family === ADDRESS_FAMILY_IPMI) return this.resolveIp(deviceId);
    if (this.deviceDataCache === null) return null;
    const data = await getCachedDeviceTelemetry(this.deviceDataCache, deviceId);
    return extractAddress(data, family);
  }

  /** Call when the BMC was reachable and rejected auth, or the hub announced a change; never on network failures. */
  invalidate(deviceId: string): void {
    this.cache.delete(deviceId);
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.lock;
    let release!: () => void;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await prev;
      return await fn();
    } finally {
      release();
    }
  }
}

let _resolver: DeviceCredentialResolver | null = null;
let _builder: (() => DeviceCredentialResolver) | null = null;

export function configureDeviceCredentialResolver(builder: () => DeviceCredentialResolver): void {
  _builder = builder;
  _resolver = null;
}

export function getDeviceCredentialResolver(): DeviceCredentialResolver {
  if (_resolver === null) {
    if (_builder === null) {
      throw new Error('DeviceCredentialResolver not configured; call configureDeviceCredentialResolver before use');
    }
    _resolver = _builder();
  }
  return _resolver;
}

export function resetDeviceCredentialResolverForTests(): void {
  _resolver = null;
  _builder = null;
}
