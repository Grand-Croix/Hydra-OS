import {
  buildBaseCommand,
  createIpmiDevice,
  detectCipher,
  run,
  withCipher,
  withCsvFlag,
  type IPMIDevice,
} from '@repo/ipmi';
import type { MonitoringTierTracker } from '@repo/monitoring-common';

import type { IpmiReader } from './device-sensors/device-sensors.types';
import type { BmcCredentialCache } from './direct-redfish';

const COMMAND_TIMEOUT_SECONDS = 30;
// a bmc no cipher suite worked on is left alone this long, so a dead account is not re-probed every scrape
const CIPHER_RETRY_MS = 600_000;
// a once-good cipher is detected again after this many commands in a row fail with it
const FAILURES_BEFORE_REDETECT = 3;

interface IpmitoolDeps {
  run: typeof run;
  detectCipher: typeof detectCipher;
  now: () => number;
}

// runs ipmitool against the bmc with the credentials the zone controller unsealed
export class IpmitoolReader implements IpmiReader {
  // an undefined cipher is a failed detection, retried after retryAt
  private readonly ciphers = new Map<
    string,
    { cipher: Promise<string | null | undefined>; retryAt: number; failures: number }
  >();

  constructor(
    private readonly creds: Pick<BmcCredentialCache, 'get'>,
    private readonly tiers: Pick<MonitoringTierTracker, 'record'>,
    private readonly deps: IpmitoolDeps = { run, detectCipher, now: () => Date.now() },
  ) {}

  async read(deviceId: string, command: readonly string[], csv: boolean): Promise<string | null> {
    const creds = await this.creds.get(deviceId);
    if (creds === null) return null;
    const device = createIpmiDevice({
      ip: creds.bmcIp,
      username: creds.username,
      password: creds.password,
      jobId: deviceId,
    });
    const cipher = await this.cipherOf(deviceId, device);
    const stdout = cipher === undefined ? null : await this.exec(withCipher(device, cipher), command, csv);
    if (cipher !== undefined) this.countOutcome(deviceId, stdout !== null);
    this.tiers.record(deviceId, stdout === null ? 'unreachable' : 'success', this.deps.now());
    return stdout;
  }

  private async exec(device: IPMIDevice, command: readonly string[], csv: boolean): Promise<string | null> {
    const base = buildBaseCommand(device);
    const argv = csv ? withCsvFlag(base) : base;
    const result = await this.deps.run([...argv, ...command], device.password, COMMAND_TIMEOUT_SECONDS, {
      cipherUsed: device.cipher,
      jobId: device.jobId,
    });
    return result.ok ? result.stdout : null;
  }

  // a bmc whose suite changed fails every command with the cached one, so the entry is dropped and detected again
  private countOutcome(deviceId: string, ok: boolean): void {
    const entry = this.ciphers.get(deviceId);
    if (entry === undefined) return;
    entry.failures = ok ? 0 : entry.failures + 1;
    if (entry.failures >= FAILURES_BEFORE_REDETECT) this.ciphers.delete(deviceId);
  }

  // the detection promise is cached so a scrape's parallel commands share one probe run
  private async cipherOf(deviceId: string, device: IPMIDevice): Promise<string | null | undefined> {
    const entry = this.ciphers.get(deviceId);
    if (entry !== undefined) {
      const cipher = await entry.cipher;
      if (cipher !== undefined || this.deps.now() < entry.retryAt) return cipher;
      // another command may have started the retry while this one waited
      const current = this.ciphers.get(deviceId);
      if (current !== undefined && current !== entry) return current.cipher;
    }
    const cipher = this.deps.detectCipher(device).then((detected) => (detected.found ? detected.cipher : undefined));
    this.ciphers.set(deviceId, { cipher, retryAt: this.deps.now() + CIPHER_RETRY_MS, failures: 0 });
    return cipher;
  }
}
