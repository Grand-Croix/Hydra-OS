import { type DhcpLease, DhcpLeaseSchema } from '@repo/api-client';
import { getErrorMessage, ipv4ToInt, zoneConfigGenerationKey } from '@repo/utils';
import { deviceRedisKeys } from './redis-keys';
import { type ScanRedis, scanKeys } from './scan-keys';

const escapeGlob = (s: string): string => s.replace(/[*?[\]\\]/g, '\\$&');

// Long enough for any leader to complete a reconcile pass and drain the marker; after that a
// restarting zone controller hydrates from Redis, where the lease key is already gone.
export const REVOKE_MARKER_TTL_SECONDS = 300;

export interface LeaseRedis extends ScanRedis {
  mget(...keys: string[]): Promise<Array<string | null>>;
  multi(): {
    set(key: string, value: string, mode: 'EX', ttl: number): unknown;
    incr(key: string): unknown;
    exec(): Promise<Array<[Error | null, unknown]> | null>;
  };
  del(...keys: string[]): Promise<number>;
  get(key: string): Promise<string | null>;
}

// Leases are plain JSON, not atom-enveloped; revoking writes a marker the zone controller drains on
// reconcile. Both key shapes are a zone controller wire contract (see the zone controller redis-keys.ts).
export class DhcpLeaseReader {
  constructor(
    private readonly redis: LeaseRedis,
    private readonly warn: (message: string) => void,
  ) {}

  /** Live leases the zone's zone controllers hold, sorted by address. */
  async listForZone(zoneId: string): Promise<DhcpLease[]> {
    const keys = await scanKeys(this.redis, deviceRedisKeys.dhcpLease(escapeGlob(zoneId), '*'));
    if (keys.length === 0) return [];
    const raws = await this.redis.mget(...keys);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const leases: DhcpLease[] = [];
    for (const [i, key] of keys.entries()) {
      const raw = raws[i];
      if (raw === null || raw === undefined) continue;
      const lease = this.parse(key, raw);
      // a lease past its expiry that Redis has not evicted yet is not live
      if (lease === null || lease.expiresAt <= nowSeconds) continue;
      leases.push(lease);
    }
    leases.sort((a, b) => (ipv4ToInt(a.ip) ?? 0) - (ipv4ToInt(b.ip) ?? 0));
    return leases;
  }

  /** Remove the lease on `ip` and queue its revocation; returns the removed lease, or null.
   *  The marker is load-bearing: the engine only re-reads the store on hydrate (see below). */
  async revokeForZone(zoneId: string, ip: string): Promise<DhcpLease | null> {
    const leaseKey = deviceRedisKeys.dhcpLease(zoneId, ip);
    const raw = await this.redis.get(leaseKey);
    if (raw === null) return null;
    const removed = this.parse(leaseKey, raw);
    if (removed === null) return null;
    // An expired-but-unevicted record is not held: the list paths already hide it, so revoking
    // it would return a lease the caller could never have seen. The zone controller TTLs the key anyway.
    if (removed.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    // Marker before delete: if the engine renews between the two writes it re-creates the
    // key, and only the marker guarantees the address is still dropped from memory.
    const tx = this.redis.multi();
    tx.set(deviceRedisKeys.dhcpLeaseRevoke(zoneId, ip), '1', 'EX', REVOKE_MARKER_TTL_SECONDS);
    // the marker is found by SCAN, so the zone config generation moves with it
    tx.incr(zoneConfigGenerationKey(zoneId));
    const results = await tx.exec();
    const failed = results?.find(([err]) => err !== null);
    if (results === null || failed) {
      throw new Error(`DHCP lease revocation for ${ip} was not queued`, { cause: failed?.[0] });
    }
    await this.redis.del(leaseKey);
    return removed;
  }

  // A corrupt record must warn: a silent null reaches the operator as a bare 404 with nothing in the log.
  parse(key: string, raw: string): DhcpLease | null {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      this.warn(`DHCP lease ${key}: unparseable JSON, skipping (${getErrorMessage(error)})`);
      return null;
    }
    const parsed = DhcpLeaseSchema.safeParse(json);
    if (!parsed.success) {
      this.warn(`DHCP lease ${key}: schema-invalid, skipping`);
      return null;
    }
    if (parsed.data.ip !== key.slice(key.lastIndexOf(':') + 1)) {
      this.warn(`DHCP lease ${key}: payload IP ${parsed.data.ip} != key suffix, skipping`);
      return null;
    }
    return parsed.data;
  }
}
