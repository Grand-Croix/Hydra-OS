import { PLUGIN_CSP_DIRECTIVES, type PluginCspContribution } from './plugin-csp';
import type { PluginManifest } from './plugin-manifest';
import type { PluginRoutePolicy } from './route-policy';

/** Every capability kind a grant can name. A table keyed on `CapabilityKind` fails to compile until it covers a new kind.
 * @experimental */
export const CAPABILITY_KINDS = ['gate', 'csp', 'db', 'route', 'csp-staff'] as const;

/** @experimental */
export type CapabilityKind = (typeof CAPABILITY_KINDS)[number];

/** One declared or granted capability: `<kind>:<item>`.
 * @experimental */
export type CapabilityItem = `${CapabilityKind}:${string}`;

/** The grammar of a capability item as a pattern, for schemas that must emit it.
 * @experimental */
export const CAPABILITY_ITEM_PATTERN = new RegExp(`^(${CAPABILITY_KINDS.join('|')}):[^\\s;,]+$`);

/** The one grammar of a capability item: a kind from `CAPABILITY_KINDS`, a colon, then one token with no space, `;` or `,`.
 * @experimental */
export function isCapabilityItem(value: string): value is CapabilityItem {
  return CAPABILITY_ITEM_PATTERN.test(value);
}

/** What `declaredCapabilities` reads: a manifest, or any value shaped like its capability fields.
 * @experimental */
export interface CapabilitySource {
  allowedGates?: readonly string[];
  csp?: PluginManifest['csp'];
  documents?: PluginManifest['documents'];
  dataAccess?: PluginManifest['dataAccess'];
  routePolicy?: Pick<PluginRoutePolicy, 'public'>;
  staffCsp?: PluginManifest['staffCsp'];
}

type DataAccess = NonNullable<PluginManifest['dataAccess']>;

// a new dataAccess literal fails to compile here until it names its item
const DATA_ACCESS_ITEMS: Record<DataAccess, CapabilityItem> = { full: 'db:full' };

// each source once, in the order of the contributions and then of the directives
function sourcesOf(contributions: readonly (PluginCspContribution | undefined)[]): string[] {
  const sources = new Set<string>();
  for (const contribution of contributions) {
    if (!contribution) continue;
    for (const directive of PLUGIN_CSP_DIRECTIVES) {
      for (const source of contribution[directive] ?? []) sources.add(source);
    }
  }
  return [...sources];
}

/** Flattens what a manifest asks for: gates in declaration order, then the CSP sources of `csp` and every document (first seen wins), then `db:full`, then one `route:public:<id>` for each public route id, then one `csp-staff:<source>` for each source of `staffCsp`.
 * @experimental */
export function declaredCapabilities(manifest: CapabilitySource): CapabilityItem[] {
  const items = (manifest.allowedGates ?? []).map((gate): CapabilityItem => `gate:${gate}`);

  const documentSources = (manifest.documents ?? []).map((document) => document.csp);
  for (const source of sourcesOf([manifest.csp, ...documentSources])) items.push(`csp:${source}`);

  if (manifest.dataAccess) items.push(DATA_ACCESS_ITEMS[manifest.dataAccess]);
  for (const id of manifest.routePolicy?.public ?? []) items.push(`route:public:${id}`);
  for (const source of sourcesOf([manifest.staffCsp])) items.push(`csp-staff:${source}`);
  return items;
}
