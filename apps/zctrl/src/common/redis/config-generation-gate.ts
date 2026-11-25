import { getTelemetryMeter } from '@repo/telemetry';
import { ZONE_CONFIG_GENERATION_KEY } from '@repo/utils';
import { z } from 'zod';

import { envInt } from '../env-utils';

export type ConfigScanReason = 'changed' | 'safety' | 'no-counter' | 'error';

export interface ConfigScanTicket {
  readonly reason: ConfigScanReason;
  commit(): void;
}

export interface ConfigGenerationReader {
  get(key: string, jobId?: string): Promise<string | null>;
}

export interface ConfigGenerationGateOptions {
  consumer: string;
  safetyIntervalMs: number;
  now?: () => number;
}

const safetyIntervalSchema = z.object({
  CONFIG_SAFETY_SCAN_SECONDS: envInt(60).pipe(z.number().int().min(1)),
});

export function loadConfigSafetyIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  return safetyIntervalSchema.parse(env).CONFIG_SAFETY_SCAN_SECONDS * 1000;
}

/** One instance per scan consumer: the hub moves the zone counter with each write of a scanned key. */
export class ConfigGenerationGate {
  private readonly scans = getTelemetryMeter('brokkr-bridge').createCounter('brokkr.config.scans', {
    description: 'Config keyspace scans started by a zone controller consumer, by consumer and reason',
  });
  private readonly consumer: string;
  private readonly safetyIntervalMs: number;
  private readonly now: () => number;
  private applied: string | null | undefined = undefined;
  private lastScanAt = 0;

  constructor(
    private readonly redis: ConfigGenerationReader,
    options: ConfigGenerationGateOptions,
  ) {
    this.consumer = options.consumer;
    this.safetyIntervalMs = options.safetyIntervalMs;
    this.now = options.now ?? Date.now;
  }

  /** A ticket means "scan now"; commit it only after the scan succeeded, so a failed scan is tried again. */
  async check(jobId?: string): Promise<ConfigScanTicket | null> {
    let reason: ConfigScanReason | null;
    let generation: string | null = null;
    try {
      generation = await this.redis.get(ZONE_CONFIG_GENERATION_KEY, jobId);
      if (generation === null) reason = 'no-counter';
      else if (generation !== this.applied) reason = 'changed';
      else if (this.now() - this.lastScanAt >= this.safetyIntervalMs) reason = 'safety';
      else reason = null;
    } catch {
      // an unreadable counter must not hide a config change, so the consumer scans as it did before the gate
      reason = 'error';
    }
    if (reason === null) return null;
    this.scans.add(1, { consumer: this.consumer, reason });
    return {
      reason,
      commit: () => {
        this.lastScanAt = this.now();
        if (reason !== 'error') this.applied = generation;
      },
    };
  }
}

export type ConfigScanGate = Pick<ConfigGenerationGate, 'check'>;

/** Scans when the gate asks or `whenSkipped` has nothing to give; commits only when `scan` resolved a value (null = it failed). */
export async function scanWhenDue<T>(
  gate: ConfigScanGate | null,
  jobId: string | undefined,
  whenSkipped: () => T | null,
  scan: () => Promise<T | null>,
): Promise<T | null> {
  const ticket = gate === null ? undefined : await gate.check(jobId);
  if (ticket === null) {
    const skipped = whenSkipped();
    if (skipped !== null) return skipped;
  }
  const value = await scan();
  if (value !== null) ticket?.commit();
  return value;
}

/** Owns the last good value of one scan consumer, and hands out copies so a caller cannot change it. */
export class GatedScan<T> {
  private lastGood: T | null = null;

  constructor(
    private readonly gate: ConfigScanGate | null,
    private readonly copy: (value: T) => T,
  ) {}

  /** `scan` resolves null when it failed; null is returned and the next call scans again. */
  async read(jobId: string | undefined, scan: () => Promise<T | null>): Promise<T | null> {
    const value = await scanWhenDue(
      this.gate,
      jobId,
      () => this.lastGood,
      async () => {
        const scanned = await scan();
        if (scanned !== null) this.lastGood = scanned;
        return scanned;
      },
    );
    return value === null ? null : this.copy(value);
  }
}
