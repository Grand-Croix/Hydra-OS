import type { PluginConfigLayer, PluginContractBinding, PluginGrantRow, PluginStatusRow } from '@repo/api-client';
import type { TableColumn } from '../../tui/components/table-renderer.js';

// an operator file label is a path, so the doctor names its kind instead
export function layerText(label: string, layers: readonly PluginConfigLayer[]): string {
  return layers.some((layer) => layer.kind === 'operator-file' && layer.spec === label) ? 'operator file' : label;
}

export function layerChain(layers: readonly PluginConfigLayer[]): string {
  if (layers.length === 0) return '(none)';
  return layers
    .map((layer) => (layer.version === undefined ? layer.spec : `${layer.spec}@${layer.version}`))
    .join(' → ');
}

// the CLI client does not validate responses, so a code from a newer hub reaches the default branch
export function pluginWhy(row: PluginStatusRow, layers: readonly PluginConfigLayer[]): string {
  const layer = layerText(row.layer ?? '', layers);
  const missing = row.missingSettings ?? [];
  switch (row.reason) {
    case 'default-on':
      return 'on by default';
    case 'configured':
      return 'on: settings are complete';
    case 'layer-on':
      return `on in ${layer}`;
    case 'default-off':
      return 'off by default';
    case 'layer-off':
      return `off in ${layer}`;
    case 'not-configured':
      return missing.length === 0 ? 'not configured' : `not configured: ${missing.join(', ')}`;
    case 'load-failed':
      return 'off: its manifest failed to load';
    case 'no-hub-backend':
      return 'off: no hub backend';
    default:
      return row.reason;
  }
}

function settingsFrom(row: PluginStatusRow, layers: readonly PluginConfigLayer[]): string {
  return Object.entries(row.settingSources)
    .map(([key, label]) => `${key}: ${layerText(label, layers)}`)
    .join(', ');
}

export function pluginColumns(layers: readonly PluginConfigLayer[]): TableColumn<PluginStatusRow>[] {
  return [
    { header: 'PLUGIN', accessor: (row) => row.id, noShrink: true },
    { header: 'VERSION', accessor: (row) => row.version },
    { header: 'ON', accessor: (row) => (row.enabled ? 'yes' : 'no') },
    { header: 'WHY', accessor: (row) => pluginWhy(row, layers) },
    { header: 'SETTINGS FROM', accessor: (row) => settingsFrom(row, layers) },
  ];
}

export function bindingBound(row: PluginContractBinding): string {
  const keyed = (provider: string): string => (row.key === undefined ? provider : `${row.key} → ${provider}`);
  if (row.provider !== null) return keyed(row.provider);
  if (row.reason === 'owner-fallback' && row.fallback !== undefined) return row.fallback;
  if (row.reason === 'every-candidate' && row.candidates.length > 0) return row.candidates.join(', ');
  return keyed('(none)');
}

export function bindingWhy(row: PluginContractBinding, layers: readonly PluginConfigLayer[]): string {
  switch (row.reason) {
    case 'bind':
    case 'prefer':
      return `${row.reason} (${layerText(row.layer ?? '', layers)})`;
    case 'only-candidate':
      return 'only candidate';
    case 'owner-fallback':
      return 'owner fallback';
    case 'no-candidate':
      return 'no candidate';
    case 'every-candidate':
      return row.candidates.length > 0 ? 'each record picks' : 'no candidate';
    default:
      return row.reason;
  }
}

export function contractColumns(layers: readonly PluginConfigLayer[]): TableColumn<PluginContractBinding>[] {
  return [
    { header: 'CONTRACT', accessor: (row) => row.contract },
    { header: 'KIND', accessor: (row) => row.cardinality },
    { header: 'BOUND', accessor: bindingBound },
    { header: 'WHY', accessor: (row) => bindingWhy(row, layers) },
  ];
}

function grantedFrom(row: PluginGrantRow, layers: readonly PluginConfigLayer[]): string {
  const labels = row.granted.map((item) => layerText(row.sources[item] ?? '', layers));
  return [...new Set(labels)].join(', ');
}

export function grantColumns(layers: readonly PluginConfigLayer[]): TableColumn<PluginGrantRow>[] {
  return [
    { header: 'PLUGIN', accessor: (row) => row.pluginId, noShrink: true },
    { header: 'GRANTED', accessor: (row) => row.granted.join(', ') },
    { header: 'FROM', accessor: (row) => grantedFrom(row, layers), noShrink: true },
  ];
}

export function notBoundLines(bindings: readonly PluginContractBinding[]): string[] {
  const unbound = bindings.flatMap((row) => {
    const holder = row.provider;
    if (row.cardinality !== 'one' || holder === null) return [];
    return row.candidates
      .filter((candidate) => candidate !== holder)
      .map((candidate) => ({ candidate, contract: row.contract, holder }));
  });
  const candidateWidth = Math.max(0, ...unbound.map((line) => line.candidate.length));
  const contractWidth = Math.max(0, ...unbound.map((line) => line.contract.length));
  return unbound.map(
    (line) =>
      `${line.candidate.padEnd(candidateWidth)}   ${line.contract.padEnd(contractWidth)}   ${line.holder} holds the binding`,
  );
}
