export interface ActiveZctrlPlugin {
  id: string;
  version: string;
}

interface RosterEntry {
  plugin: { id: string; version: string; bridgeModule?: unknown };
  enabled: boolean;
}

export function activePluginRoster(entries: readonly RosterEntry[]): ActiveZctrlPlugin[] {
  return entries
    .filter((entry) => entry.enabled && entry.plugin.bridgeModule !== undefined)
    .map((entry) => ({ id: entry.plugin.id, version: entry.plugin.version }));
}

let snapshot: ActiveZctrlPlugin[] = [];

export function setActiveZctrlPlugins(plugins: ActiveZctrlPlugin[]): void {
  snapshot = plugins;
}

export function getActiveZctrlPlugins(): ActiveZctrlPlugin[] {
  return snapshot;
}

export function resetActiveZctrlPluginsForTests(): void {
  snapshot = [];
}
