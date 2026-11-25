import {
  CAPABILITY_KINDS,
  type CapabilityItem,
  type CapabilityKind,
  declaredCapabilities,
  isCapabilityItem,
  PLUGIN_CSP_DIRECTIVES,
  type PluginCspContribution,
  type PluginManifest,
} from '@hydrahost/plugin-sdk';

import { RECORDS_PACKAGE } from './discover.js';
import type { GrantSetting } from './hydraos-config.js';
import { type InvalidGrant, overlayKey } from './overlay.js';
import {
  type ContractBindingLogger,
  type ContractProblem,
  fail,
  formatProblems,
  info,
  warn,
} from './resolve-contracts.js';
import type { PluginGrantRow } from './status.js';

type GrantManifest = Pick<
  PluginManifest,
  'allowedGates' | 'csp' | 'documents' | 'dataAccess' | 'routePolicy' | 'staffCsp'
>;

export interface GrantPlugin {
  id: string;
  enabled: boolean;
  manifest: GrantManifest;
  usesRecords: boolean;
}

export interface PluginCapabilities {
  gates: readonly string[];
  csp: PluginCspContribution;
  dataAccess: boolean;
  publicRoutes: readonly string[];
  // never merged into csp: a csp grant gives no staff source, and a csp-staff grant gives no csp source
  staffCsp: PluginCspContribution;
}

export interface CapabilityGrantTable {
  rows: PluginGrantRow[];
  problems: ContractProblem[];
  // declared ∩ granted per enabled plugin id
  capabilities: ReadonlyMap<string, PluginCapabilities>;
}

export class CapabilityGrantError extends Error {
  readonly problems: readonly ContractProblem[];

  constructor(problems: readonly ContractProblem[]) {
    super(formatProblems('capability grants failed', problems));
    this.name = 'CapabilityGrantError';
    this.problems = problems;
  }
}

type Check = (item: CapabilityItem, granted: ReadonlySet<CapabilityItem>) => boolean;

const PUBLIC_ROUTE_PREFIX = 'route:public:';

// one check per kind: a kind without an entry does not compile, and a later kind can look past the list
const CHECKS: Record<CapabilityKind, Check> = {
  gate: (item, granted) => granted.has(item),
  csp: (item, granted) => granted.has(item),
  db: (item, granted) => item === 'db:full' && granted.has(item),
  route: (item, granted) => item.startsWith(PUBLIC_ROUTE_PREFIX) && granted.has(item),
  'csp-staff': (item, granted) => granted.has(item),
};

export function resolveCapabilityGrants(input: {
  plugins: readonly GrantPlugin[];
  installedIds: ReadonlySet<string>;
  grants: readonly GrantSetting[];
  file: string | undefined;
  invalid: readonly InvalidGrant[];
}): CapabilityGrantTable {
  const rows: PluginGrantRow[] = [];
  const problems: ContractProblem[] = [];
  const capabilities = new Map<string, PluginCapabilities>();
  for (const { variable, piece } of input.invalid) {
    problems.push(
      fail(
        'G4',
        [
          `${variable} holds an item that is not <kind>:<value>: "${piece}"`,
          'Fix: write each item as gate:<name>, csp:<source>, csp-staff:<source>, db:full or route:public:<route id>, with commas between items.',
        ].join('\n'),
      ),
    );
  }
  for (const plugin of input.plugins) {
    if (!plugin.enabled) continue;
    // a public route id is free text, so its item can break the grammar that a grant must match
    const items = declaredCapabilities(plugin.manifest);
    const declared = items.filter((item) => isCapabilityItem(item));
    const malformed = items.filter((item) => !isCapabilityItem(item));
    const settings = input.grants.filter((setting) => setting.pluginId === plugin.id);
    const granted = new Set(settings.map((setting) => setting.item));
    const missing = declared.filter((item) => !CHECKS[kindOf(item)](item, granted));
    const extra = [...granted].filter((item) => !declared.includes(item));
    capabilities.set(plugin.id, capabilitiesOf(plugin.manifest, granted));
    rows.push({
      pluginId: plugin.id,
      declared,
      granted: [...granted],
      missing,
      sources: Object.fromEntries(settings.map((setting) => [setting.item, setting.layer])),
    });
    if (malformed.length > 0) {
      problems.push(
        fail(
          'G5',
          [
            `Plugin "${plugin.id}" declares ${listItems(malformed)}, and a capability item holds no space, ";" or ",".`,
            'Fix: change the manifest of the plugin.',
          ].join('\n'),
        ),
      );
    }
    // a record reads through the full host client, which only this declaration puts under a grant
    if (plugin.usesRecords && plugin.manifest.dataAccess !== 'full') {
      problems.push(
        fail(
          'G6',
          [
            `Plugin "${plugin.id}" depends on ${RECORDS_PACKAGE}, and its manifest does not declare dataAccess: 'full'.`,
            "Fix: add dataAccess: 'full' to the manifest of the plugin, and grant db:full.",
            `Or disable it: HYDRAOS_PLUGIN_${overlayKey(plugin.id)}_ENABLED=false`,
          ].join('\n'),
        ),
      );
    }
    if (missing.length > 0) problems.push(fail('G1', missingMessage(plugin.id, missing, input.file)));
    if (extra.length > 0) {
      problems.push(
        warn(
          'G2',
          `Plugin "${plugin.id}" does not declare ${listItems(extra)}, granted by ${layersOf(settings, extra)}; the grant is ignored.`,
        ),
      );
    }
  }
  for (const id of new Set(input.grants.map((setting) => setting.pluginId))) {
    if (input.installedIds.has(id)) continue;
    const settings = input.grants.filter((setting) => setting.pluginId === id);
    problems.push(info('G3', `grants for "${id}" in ${layersOf(settings)} name no installed plugin; ignored`));
  }
  return { rows, problems, capabilities };
}

// declared ∩ granted: a granted item the manifest does not declare widens nothing
export function capabilitiesOf(manifest: GrantManifest, granted: ReadonlySet<CapabilityItem>): PluginCapabilities {
  const grantedSources = (
    kind: 'csp' | 'csp-staff',
    contributions: readonly (PluginCspContribution | undefined)[],
  ): PluginCspContribution => {
    const kept: PluginCspContribution = {};
    for (const contribution of contributions) {
      if (!contribution) continue;
      for (const directive of PLUGIN_CSP_DIRECTIVES) {
        const sources = contribution[directive];
        if (sources === undefined) continue;
        const present = kept[directive] ?? [];
        kept[directive] = [
          ...present,
          ...sources.filter((source) => !present.includes(source) && CHECKS[kind](`${kind}:${source}`, granted)),
        ];
      }
    }
    return kept;
  };
  return {
    gates: (manifest.allowedGates ?? []).filter((gate) => CHECKS.gate(`gate:${gate}`, granted)),
    csp: grantedSources('csp', [manifest.csp, ...(manifest.documents ?? []).map((document) => document.csp)]),
    dataAccess: manifest.dataAccess === 'full' && CHECKS.db('db:full', granted),
    publicRoutes: (manifest.routePolicy?.public ?? []).filter((id) =>
      CHECKS.route(`${PUBLIC_ROUTE_PREFIX}${id}`, granted),
    ),
    staffCsp: grantedSources('csp-staff', [manifest.staffCsp]),
  };
}

export function assertCapabilityGrants(table: CapabilityGrantTable, logger: ContractBindingLogger): void {
  const failures = table.problems.filter((problem) => problem.level === 'fail');
  if (failures.length > 0) throw new CapabilityGrantError(failures);
  for (const problem of table.problems) {
    if (problem.level === 'warn') logger.warn(problem.message);
    else logger.log(problem.message);
  }
}

function missingMessage(id: string, missing: readonly CapabilityItem[], file: string | undefined): string {
  const them = missing.length === 1 ? 'it' : 'them';
  return [
    `Plugin "${id}" declares ${listItems(missing)}, and no layer grants ${them}.`,
    ...fixLines(id, missing, file),
    `Or set HYDRAOS_PLUGIN_${overlayKey(id)}_GRANTS=${missing.join(',')}`,
    `Or disable it: HYDRAOS_PLUGIN_${overlayKey(id)}_ENABLED=false`,
  ].join('\n');
}

function fixLines(id: string, missing: readonly CapabilityItem[], file: string | undefined): string[] {
  const json = `"${id}": [${missing.map((item) => `"${item}"`).join(', ')}]`;
  if (file === undefined) {
    return ['Fix: create hydraos.config.json, point HYDRAOS_CONFIG at it, and add:', `  { "grants": { ${json} } }`];
  }
  const ts = `'${id}': [${missing.map((item) => `'${item}'`).join(', ')}]`;
  return [`Fix: add this to ${file}:`, `  ${file.endsWith('.json') ? `"grants": { ${json} }` : `grants: { ${ts} },`}`];
}

function kindOf(item: CapabilityItem): CapabilityKind {
  const kind = CAPABILITY_KINDS.find((candidate) => item.startsWith(`${candidate}:`));
  if (kind === undefined) throw new Error(`capability item "${item}" names no kind`);
  return kind;
}

function listItems(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function layersOf(settings: readonly GrantSetting[], items?: readonly string[]): string {
  const named = items === undefined ? settings : settings.filter((setting) => items.includes(setting.item));
  return [...new Set(named.map((setting) => setting.layer))].join(', ');
}
