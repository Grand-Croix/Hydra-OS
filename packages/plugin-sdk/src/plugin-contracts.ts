import type { ContractId, ContractImplementations } from './contracts';

/** Contract bindings, scoped by the hub to the calling plugin.
 * @experimental */
export const PLUGIN_CONTRACTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_CONTRACTS');

/** @experimental */
export interface ContractImplementationEntry<K extends ContractId> {
  pluginId: string;
  implementation: ContractImplementations[K];
}

/** @experimental */
export type ContractChoice<K extends ContractId> =
  | { status: 'chosen'; pluginId: string; implementation: ContractImplementations[K] }
  | { status: 'missing'; pluginId: string }
  | { status: 'required'; candidates: readonly string[] }
  | { status: 'off' };

/** Reads take only ids that the plugin lists under provides, requires or optional.
 * @experimental */
export interface PluginContracts {
  /** plugin id that holds the binding, or undefined; undefined for a many contract */
  provider(id: ContractId, key?: string): string | undefined;
  /** the bound implementation, or undefined when the owner fallback runs or the role is off; call it at request time */
  get<K extends ContractId>(id: K, key?: string): ContractImplementations[K] | undefined;
  /** every candidate of a many contract, in plugin-id order */
  all<K extends ContractId>(id: K): readonly ContractImplementationEntry<K>[];
  /** applies the stored-choice rules of a many contract to one record */
  choose<K extends ContractId>(id: K, stored: string | null): ContractChoice<K>;
}
