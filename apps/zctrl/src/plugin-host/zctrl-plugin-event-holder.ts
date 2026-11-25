import type { BrokkrEventMap, BrokkrEventName, PluginEventBus } from '@hydrahost/plugin-sdk';

let bus: PluginEventBus | null = null;

export function setZctrlPluginEventBus(value: PluginEventBus): void {
  bus = value;
}

export function getZctrlPluginEventBus(): PluginEventBus | null {
  return bus;
}

export function resetZctrlPluginEventBusForTests(): void {
  bus = null;
}

export function emitZctrlPluginEvent<E extends BrokkrEventName>(event: E, payload: BrokkrEventMap[E]): void {
  bus?.emit(event, payload);
}
