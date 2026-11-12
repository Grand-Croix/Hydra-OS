import { createHash, randomBytes } from 'node:crypto';

import type { BridgeProxyClient, SnmpPassphrases } from '../../bridge/bridge-proxy.client';
import { logWarning } from '../../logger';

import type { OwnedDevice } from './telegraf-config-renderer.service';

export const SNMP_SECRET_STORE_ID = 'brokkr';
// matches the bridge's target refresh, so a rotated secret reaches telegraf within about five minutes
const PASSPHRASE_TTL_MS = 5 * 60 * 1000;

// telegraf secret keys allow only [A-Za-z0-9_]
export function snmpSecretKey(deviceId: string, which: 'auth' | 'priv'): string {
  return `snmp_${deviceId.replace(/[^A-Za-z0-9]/g, '_')}_${which}`;
}

// passphrases for the v3 devices owned.conf references, served to telegraf's http secret store so they
// never land on disk
export class SnmpSecretStore {
  private readonly entries = new Map<string, { passphrases: SnmpPassphrases; fetchedAt: number }>();
  // the params and the passphrases refresh on separate clocks, so a rotation can leave authPriv params with no priv
  private needsPriv = new Set<string>();
  // per-process, so the revision changes on rotation without the rendered file revealing anything
  private readonly salt = randomBytes(16);

  constructor(
    private readonly proxy: Pick<BridgeProxyClient, 'snmpCredentials'>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async refresh(devices: readonly OwnedDevice[]): Promise<void> {
    const wanted = new Set(devices.filter((d) => d.snmp_v3 != null).map((d) => d.device_id));
    this.needsPriv = new Set(devices.filter((d) => d.snmp_v3?.priv_protocol != null).map((d) => d.device_id));
    for (const id of [...this.entries.keys()]) if (!wanted.has(id)) this.entries.delete(id);
    await Promise.all(
      [...wanted].map(async (deviceId) => {
        const entry = this.entries.get(deviceId);
        if (entry !== undefined && this.now() - entry.fetchedAt < PASSPHRASE_TTL_MS) return;
        const passphrases = await this.proxy.snmpCredentials(deviceId);
        // a failed lookup keeps the last good passphrases rather than dropping the device from owned.conf
        if (passphrases !== null) {
          this.entries.set(deviceId, { passphrases, fetchedAt: this.now() });
          return;
        }
        logWarning(
          entry === undefined
            ? `snmp passphrases unavailable for ${deviceId}; rendering no snmp input for it`
            : `snmp passphrases unavailable for ${deviceId}; keeping the last good ones`,
          { appClassName: 'SnmpSecretStore' },
        );
      }),
    );
  }

  // telegraf refuses the whole config when a referenced secret is missing, so only these devices render v3
  readyDeviceIds(): string[] {
    return [...this.entries]
      .filter(([deviceId, { passphrases }]) => passphrases.privPass !== null || !this.needsPriv.has(deviceId))
      .map(([deviceId]) => deviceId)
      .sort();
  }

  secrets(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [deviceId, { passphrases }] of this.entries) {
      out[snmpSecretKey(deviceId, 'auth')] = passphrases.authPass;
      if (passphrases.privPass !== null) out[snmpSecretKey(deviceId, 'priv')] = passphrases.privPass;
    }
    return out;
  }

  // telegraf reads the store when it loads the config, so a rotation must change owned.conf to be picked up
  revision(): string {
    const body = JSON.stringify(Object.entries(this.secrets()).sort(([a], [b]) => a.localeCompare(b)));
    return createHash('sha256').update(this.salt).update(body).digest('hex').slice(0, 16);
  }
}
