// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface HydraOsEventMap {}

export type HydraOsEventName = keyof HydraOsEventMap & string;

export type HydraOsEventHandler<E extends HydraOsEventName> = (payload: HydraOsEventMap[E]) => void | Promise<void>;

export const PLUGIN_EVENT_BUS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_EVENT_BUS');

export const HOST_PLUGIN_ID = 'host';

/** Handler failures are isolated per handler — catch and log inside yours. Unsubscribe (via `on()`'s return) in `onModuleDestroy` to avoid leaks. */
export interface PluginEventBus {
  emit<E extends HydraOsEventName>(event: E, payload: HydraOsEventMap[E]): void;

  on<E extends HydraOsEventName>(event: E, handler: HydraOsEventHandler<E>, opts?: { pluginId?: string }): () => void;

  off<E extends HydraOsEventName>(event: E, handler: HydraOsEventHandler<E>): void;
}
