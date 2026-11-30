import type { HydraOsEventHandler, HydraOsEventMap, HydraOsEventName, PluginEventBus } from '@hydrahost/plugin-sdk';
import { EventEmitter } from 'node:events';
import { vi } from 'vitest';

/** An in-memory PLUGIN_EVENT_BUS; `fire` awaits every handler, so a spec sees what a subscriber wrote. */
export function fakeEventBus() {
  const emitter = new EventEmitter();
  const off = vi.fn();
  const bus = {
    emit: vi.fn(),
    on: vi.fn(<E extends HydraOsEventName>(event: E, handler: HydraOsEventHandler<E>) => {
      emitter.on(event, handler);
      return off;
    }),
    off: vi.fn(),
  } satisfies PluginEventBus;
  const fire = async <E extends HydraOsEventName>(event: E, payload: HydraOsEventMap[E]): Promise<void> => {
    await Promise.all(emitter.listeners(event).map((listener) => listener(payload)));
  };
  return { bus, off, fire, events: () => emitter.eventNames().map(String) };
}
