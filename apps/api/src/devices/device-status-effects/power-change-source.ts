import type { HydraOsEventMap } from '@hydrahost/plugin-sdk';
import { AsyncLocalStorage } from 'node:async_hooks';

export type PowerChangeSource = HydraOsEventMap['device.power_changed']['source'];

const sourceStorage = new AsyncLocalStorage<PowerChangeSource>();

/** Names who wrote Server.powerStatus, for the device-effects extension's device.power_changed. An unscoped write
 * reports 'other'. */
export function withPowerChangeSource<T>(source: PowerChangeSource, write: () => PromiseLike<T>): Promise<T> {
  // Await inside the scope: Prisma calls are lazy and would otherwise run (and fan out) outside it.
  return sourceStorage.run(source, async () => await write());
}

export function currentPowerChangeSource(): PowerChangeSource {
  return sourceStorage.getStore() ?? 'other';
}
