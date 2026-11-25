import { LIVE_OS_SLUGS } from '@repo/utils';

export type DbLayerKind = 'BASE' | 'COMPONENT' | 'LEGACY' | 'LIVE';

// layer-forge's layer-groups.json values; the seed creates the group with them only when the manifest omits it
export const LIVE_OS_GROUP = { slug: 'liveOS', name: 'Live OS Image', selectionType: 'MULTI_SELECT' } as const;

// liveOS entries are bootable images the zone controller serves, not components a provision installs
export function manifestEntryToDbKind(entry: { kind: 'base' | 'component' | 'legacy'; group: string }): DbLayerKind {
  if (entry.group === LIVE_OS_GROUP.slug) return 'LIVE';
  return entry.kind === 'base' ? 'BASE' : entry.kind === 'legacy' ? 'LEGACY' : 'COMPONENT';
}

// the live OS choices stay selectable when a manifest omits them
export function keepSlugsFor(manifestSlugs: Iterable<string>, systemSlugs: readonly string[]): string[] {
  return [...new Set([...manifestSlugs, ...systemSlugs, ...LIVE_OS_SLUGS])];
}

export function liveOsManifestMismatch(manifestLiveSlugs: Iterable<string>): {
  missingFromManifest: string[];
  unknownToHub: string[];
} {
  const manifest = new Set(manifestLiveSlugs);
  return {
    missingFromManifest: LIVE_OS_SLUGS.filter((slug) => !manifest.has(slug)),
    unknownToHub: [...manifest].filter((slug) => !LIVE_OS_SLUGS.some((known) => known === slug)),
  };
}
