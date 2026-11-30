import type { HydraOsEventMap, HydraOsEventName, PluginEventBus } from '@hydrahost/plugin-sdk';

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

export function emitZctrlPluginEvent<E extends HydraOsEventName>(event: E, payload: HydraOsEventMap[E]): void {
  bus?.emit(event, payload);
}
