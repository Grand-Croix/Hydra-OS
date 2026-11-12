import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetTelegrafCacheForTests, setTelegrafCache } from '../telegraf-cache-holder';
import { type TelegrafCache } from '../telegraf-factory';
import { getTelegrafFactoryHandle, resetTelegrafFactoryForTests } from '../telegraf-singleton';
import { configureTelegrafForBridge } from '../telegraf-wiring';

class OneDeviceCache implements TelegrafCache {
  async secretHget(): Promise<string | null> {
    return null;
  }
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<unknown> {
    return 'OK';
  }
  async scan(): Promise<string[]> {
    return ['device:dev1:telemetry'];
  }
}

const RESCAN_MS = 300_000;

async function collectActiveIds(): Promise<string[]> {
  const handle = getTelegrafFactoryHandle();
  const ids: string[] = [];
  for await (const id of handle.moduleOptions.activeDevices.iterActiveDeviceIds('', RESCAN_MS)) {
    ids.push(id);
  }
  return ids;
}

describe('configureTelegrafForBridge', () => {
  beforeEach(() => {
    resetTelegrafFactoryForTests();
    resetTelegrafCacheForTests();
    setTelegrafCache(new OneDeviceCache());
  });

  afterEach(() => {
    resetTelegrafFactoryForTests();
    resetTelegrafCacheForTests();
  });

  it('wires the live cache when telegraf + orchestrator are both enabled', async () => {
    configureTelegrafForBridge({ TELEGRAF_ENABLED: 'true', BRIDGE_ORCHESTRATOR_ENABLED: 'true' });
    expect(await collectActiveIds()).toEqual(['dev1']);
  });

  it('stays inert (empty active-devices) when telegraf is disabled', async () => {
    configureTelegrafForBridge({ TELEGRAF_ENABLED: 'false', BRIDGE_ORCHESTRATOR_ENABLED: 'true' });
    expect(await collectActiveIds()).toEqual([]);
  });

  it('stays inert when the orchestrator is degraded, even with telegraf enabled', async () => {
    configureTelegrafForBridge({ TELEGRAF_ENABLED: 'true', BRIDGE_ORCHESTRATOR_ENABLED: 'false' });
    expect(await collectActiveIds()).toEqual([]);
  });
});

class CountingCache implements TelegrafCache {
  scans = 0;
  constructor(private keys: string[]) {}
  setKeys(keys: string[]): void {
    this.keys = keys;
  }
  async secretHget(): Promise<string | null> {
    return null;
  }
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<unknown> {
    return 'OK';
  }
  async scan(pattern: string): Promise<string[]> {
    this.scans += 1;
    return pattern === 'device:*:telemetry' ? this.keys : [];
  }
}

describe('telegraf active-device scans', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetTelegrafFactoryForTests();
    resetTelegrafCacheForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetTelegrafFactoryForTests();
    resetTelegrafCacheForTests();
  });

  it('reuses the device list between publisher ticks instead of rescanning the shared keyspace', async () => {
    const cache = new CountingCache(['device:dev1:telemetry']);
    setTelegrafCache(cache);
    configureTelegrafForBridge({ TELEGRAF_ENABLED: 'true', BRIDGE_ORCHESTRATOR_ENABLED: 'true' });

    expect(await collectActiveIds()).toEqual(['dev1']);
    const scansAfterFirst = cache.scans;
    vi.advanceTimersByTime(10_000);
    expect(await collectActiveIds()).toEqual(['dev1']);
    expect(cache.scans).toBe(scansAfterFirst);
  });

  it('picks up added devices once the rescan window passes', async () => {
    const cache = new CountingCache(['device:dev1:telemetry']);
    setTelegrafCache(cache);
    configureTelegrafForBridge({ TELEGRAF_ENABLED: 'true', BRIDGE_ORCHESTRATOR_ENABLED: 'true' });

    await collectActiveIds();
    cache.setKeys(['device:dev1:telemetry', 'device:dev2:telemetry']);
    vi.advanceTimersByTime(RESCAN_MS - 1_000);
    expect(await collectActiveIds()).toEqual(['dev1']);
    vi.advanceTimersByTime(1_000);
    expect((await collectActiveIds()).sort()).toEqual(['dev1', 'dev2']);
  });

  it('rescans every tick while the zone still looks empty so a warming bridge is not held back', async () => {
    const cache = new CountingCache([]);
    setTelegrafCache(cache);
    configureTelegrafForBridge({ TELEGRAF_ENABLED: 'true', BRIDGE_ORCHESTRATOR_ENABLED: 'true' });

    expect(await collectActiveIds()).toEqual([]);
    cache.setKeys(['device:dev1:telemetry']);
    vi.advanceTimersByTime(10_000);
    expect(await collectActiveIds()).toEqual(['dev1']);
  });
});
