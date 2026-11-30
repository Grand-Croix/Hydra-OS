import { LIVE_OS_FLAVORS, LIVE_OS_SOURCES } from './live-os';

// what the zone controller records at chain render about the boot it handed the machine
export const DISCOVERY_FLAVORS = LIVE_OS_FLAVORS;
export type DiscoveryFlavor = (typeof DISCOVERY_FLAVORS)[number];

// 'tag' and 'zone-tag' stay readable until the cleanup release: the hub's chain-hit parser drops an unknown reason
export const DISCOVERY_FLAVOR_REASONS = [
  ...LIVE_OS_SOURCES,
  'placeholder',
  'single-flavor',
  'enrich-override',
  'tag',
  'zone-tag',
] as const;
export type DiscoveryFlavorReason = (typeof DISCOVERY_FLAVOR_REASONS)[number];

export const KERNEL_NETWORK_MODES = ['static', 'dhcp-fallback', 'dhcp'] as const;
export type KernelNetworkMode = (typeof KERNEL_NETWORK_MODES)[number];

// the names the `brokkr-live` chain fetches; the zone controller's brokkr_live.ipxe.njk hard-codes them
export const DISCOVERY_IMAGE_FILES: readonly string[] = ['vmlinuz', 'initrd.img'];
export const DISCOVERY_ISO_FILE = 'brokkr-discovery.iso';
export const REQUIRED_DISCOVERY_FILES: readonly string[] = [...DISCOVERY_IMAGE_FILES, DISCOVERY_ISO_FILE];
