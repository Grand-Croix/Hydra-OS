export const IPXE_CUSTOM_SLUG = 'ipxe-custom';

// The system rows seed-from-manifest creates and the migration consumer creates before the first hub start.
export const BASE_OS_LAYER_GROUP = { slug: 'baseOS', name: 'Base OS Images', selectionType: 'SINGLE_SELECT' } as const;

export const IPXE_CUSTOM_LAYER = {
  slug: IPXE_CUSTOM_SLUG,
  name: 'iPXE Custom',
  kind: 'BASE',
  family: 'base',
  group: BASE_OS_LAYER_GROUP.slug,
} as const;

export const IPXE_CUSTOM_SLUGS = [IPXE_CUSTOM_SLUG, 'ipxe-custom-tee'] as const;

export type IpxeCustomSlug = (typeof IPXE_CUSTOM_SLUGS)[number];

// Takes `unknown` so the zone controller can call it on an unvalidated saga payload; the predicate keeps
// callers that already hold a string from losing the argument check.
export function isIpxeCustomOs(slug: unknown): slug is IpxeCustomSlug {
  return IPXE_CUSTOM_SLUGS.some((candidate) => candidate === slug);
}
