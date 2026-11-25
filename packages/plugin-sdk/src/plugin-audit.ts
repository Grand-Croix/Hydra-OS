/** @experimental */
export const PLUGIN_AUDIT = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_AUDIT');

/** @experimental */
export type PluginAuditJsonValue =
  | string
  | number
  | boolean
  | null
  | PluginAuditJsonValue[]
  | { [key: string]: PluginAuditJsonValue };

/** @experimental */
export interface PluginAuditEntry {
  /** dot-separated lower-case words, for example 'servers.decommission' */
  action: string;
  target?: { type: string; id: string };
  /** tenant that the action touched; defaults to the organization of the request */
  organizationId?: string;
  metadata?: Readonly<Record<string, PluginAuditJsonValue>>;
}

/** Writes one audit row for each entry; a failed write rejects. @experimental */
export interface PluginAudit {
  record(entry: PluginAuditEntry): Promise<void>;
}
