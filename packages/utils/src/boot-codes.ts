export const BOOT_SEVERITIES: readonly ['error', 'warn', 'info'] = ['error', 'warn', 'info'];
export type BootSeverity = (typeof BOOT_SEVERITIES)[number];

// the stage of onboarding that observes the finding; onboarding is the one stage no network boot is part of
export const BOOT_STAGES = ['bridge-config', 'dhcp', 'chain', 'live-os', 'identity', 'onboarding', 'meta'] as const;
export type BootStage = (typeof BOOT_STAGES)[number];

// the code string is what operators, logs and the wire carry; code reads the name so a typo cannot compile
export const BOOT_CODE = {
  ipxeBinaryMissing: 'PXE-01',
  chainAddressUnusable: 'PXE-02',
  proxyWithoutAuthority: 'PXE-04',
  bootFilesMissing: 'PXE-06',
  chainHostUnresolved: 'PXE-07',
  legacyBiosClient: 'PXE-101',
  noDhcpSubnet: 'PXE-102',
  noBootFile: 'PXE-103',
  allowlistExcludes: 'PXE-104',
  bridgeNotAnswering: 'PXE-105',
  identityMismatch: 'PXE-106',
  unevaluated: 'PXE-107',
  ipxeUnstamped: 'PXE-108',
  ipxeBakedElsewhere: 'PXE-109',
  refused: 'PXE-110',
  silent: 'PXE-111',
  authoritativeBesideDhcp: 'PXE-112',
  noFullImage: 'PXE-113',
  poolExhausted: 'PXE-114',
  nak: 'PXE-115',
  imageDownloadFailed: 'PXE-116',
  liveOsNoNetwork: 'PXE-117',
  liveOsNeverReachedBridge: 'PXE-118',
  identityClaimed: 'PXE-119',
  imageNeverFetched: 'PXE-122',
  addressNotOnNic: 'ONB-01',
  phoneHomeExpired: 'ONB-02',
} as const;
export type BootCode = (typeof BOOT_CODE)[keyof typeof BOOT_CODE];

export interface BootCodeSpec {
  code: BootCode;
  severity: BootSeverity;
  stage: BootStage;
  title: string;
  /** Names the field and the page or command that fixes it. Read by an operator with no repo access. */
  remedy: string;
}

const CODES = {
  [BOOT_CODE.ipxeBinaryMissing]: {
    code: BOOT_CODE.ipxeBinaryMissing,
    severity: 'error',
    stage: 'bridge-config',
    title: 'No iPXE EFI binary for a served architecture',
    remedy:
      'Run the iPXE build for every architecture in DISCOVERY_ARCHITECTURES, or drop the unbuilt architecture from that variable.',
  },
  [BOOT_CODE.chainAddressUnusable]: {
    code: BOOT_CODE.chainAddressUnusable,
    severity: 'error',
    stage: 'bridge-config',
    title: 'BRIDGE_URL is unusable as a chain address',
    remedy:
      'Set BRIDGE_URL to the zone controller provisioning-NIC address, for example http://10.0.1.2:8000. A loopback address or a public name cannot be reached by a booting machine.',
  },
  [BOOT_CODE.proxyWithoutAuthority]: {
    code: BOOT_CODE.proxyWithoutAuthority,
    severity: 'warn',
    stage: 'dhcp',
    title: 'Proxy DHCP with no declared authoritative peer',
    remedy:
      'Tick the external authoritative DHCP server box on the prefix DHCP settings in the hub, or set the prefix mode to AUTHORITATIVE.',
  },
  [BOOT_CODE.bootFilesMissing]: {
    code: BOOT_CODE.bootFilesMissing,
    severity: 'error',
    stage: 'bridge-config',
    title: 'Discovery boot files missing for a served architecture',
    remedy:
      'Sync vmlinuz, initrd.img and brokkr-discovery.iso for every served architecture, or drop the architecture from DISCOVERY_ARCHITECTURES.',
  },
  [BOOT_CODE.chainHostUnresolved]: {
    code: BOOT_CODE.chainHostUnresolved,
    severity: 'error',
    stage: 'bridge-config',
    title: 'The advertised chain host does not resolve',
    remedy:
      'Advertise a resolver on a prefix, or set BRIDGE_URL to an address literal so a booting machine does not depend on DNS.',
  },
  [BOOT_CODE.legacyBiosClient]: {
    code: BOOT_CODE.legacyBiosClient,
    severity: 'error',
    stage: 'dhcp',
    title: 'Client requested legacy BIOS network boot',
    remedy:
      'Set the machine firmware to UEFI and disable CSM. The zone controller serves UEFI iPXE only and ships no legacy build.',
  },
  [BOOT_CODE.noDhcpSubnet]: {
    code: BOOT_CODE.noDhcpSubnet,
    severity: 'error',
    stage: 'dhcp',
    title: 'No DHCP subnet is built for this segment',
    remedy:
      'Set a DHCP mode on the prefix that contains the zone controller address, in the hub prefix DHCP settings. An unset mode serves nothing.',
  },
  [BOOT_CODE.noBootFile]: {
    code: BOOT_CODE.noBootFile,
    severity: 'error',
    stage: 'dhcp',
    title: 'The prefix offers no boot file',
    remedy:
      'Select an iPXE build target on the prefix DHCP settings. Without one the zone controller assigns addresses and offers no boot file.',
  },
  [BOOT_CODE.allowlistExcludes]: {
    code: BOOT_CODE.allowlistExcludes,
    severity: 'error',
    stage: 'dhcp',
    title: 'The proxy MAC allowlist excludes this machine',
    remedy:
      'Add the machine PXE MAC to the prefix proxy allowlist in the hub. An empty allowlist admits only already-known devices.',
  },
  [BOOT_CODE.bridgeNotAnswering]: {
    code: BOOT_CODE.bridgeNotAnswering,
    severity: 'error',
    stage: 'dhcp',
    title: 'The zone controller is not answering DHCP',
    remedy:
      'Check that this zone controller holds leadership and finished lease hydration. A follower or an unhydrated zone controller drops every packet.',
  },
  [BOOT_CODE.identityMismatch]: {
    code: BOOT_CODE.identityMismatch,
    severity: 'error',
    stage: 'identity',
    title: 'The PXE MAC and the BMC address name different devices',
    remedy: 'Correct the device interfaces on the hub so one device owns both the PXE MAC and the BMC address.',
  },
  [BOOT_CODE.unevaluated]: {
    code: BOOT_CODE.unevaluated,
    severity: 'warn',
    stage: 'meta',
    title: 'A readiness check could not be evaluated',
    remedy:
      'The subject of the check was unreachable, so its result is unknown rather than passing. Retry once the zone controller and hub are both reachable. When a PXE wait ends with this code, Redfish listed no host NIC MAC and no boot since power-on carried the system UUID: check the BMC network inventory, or let the machine boot once so its discovery record names the BMC.',
  },
  [BOOT_CODE.ipxeUnstamped]: {
    code: BOOT_CODE.ipxeUnstamped,
    severity: 'error',
    stage: 'bridge-config',
    title: 'The iPXE binaries carry no bake stamp',
    remedy:
      'Rebuild and redeploy the zone controller image. Its iPXE build writes .chain-stamp.json beside the binaries. If you supply your own iPXE binaries, write that file with the chain_base_url they were built for. Unstamped binaries may chain anywhere.',
  },
  [BOOT_CODE.ipxeBakedElsewhere]: {
    code: BOOT_CODE.ipxeBakedElsewhere,
    severity: 'error',
    stage: 'bridge-config',
    title: 'The iPXE binaries are baked for another chain host',
    remedy:
      'Rebuild the zone controller image with the CHAIN_BASE_URL build argument on the BRIDGE_URL host, or set BRIDGE_URL to the host the binaries chain to, so the chainloader reaches this zone controller.',
  },
  [BOOT_CODE.refused]: {
    code: BOOT_CODE.refused,
    severity: 'error',
    stage: 'dhcp',
    title: 'The zone controller heard this machine and refused it',
    remedy:
      'The machine sent a PXE request that the proxy allowlist refused, so cabling and firmware are fine. Add its PXE MAC to the prefix proxy allowlist in the hub prefix DHCP settings.',
  },
  [BOOT_CODE.silent]: {
    code: BOOT_CODE.silent,
    severity: 'warn',
    stage: 'dhcp',
    title: 'No PXE request from this machine has reached the zone controller',
    remedy:
      'Power the machine on with a network boot. If it stays silent, check the cable, the firmware boot order, and that the machine shares a segment with the zone controller uplink.',
  },
  [BOOT_CODE.authoritativeBesideDhcp]: {
    code: BOOT_CODE.authoritativeBesideDhcp,
    severity: 'error',
    stage: 'dhcp',
    title: 'The uplink prefix is AUTHORITATIVE on a LAN that already has a DHCP server',
    remedy:
      'Open the prefix that contains the zone controller uplink address in the hub prefix DHCP settings, set the DHCP mode to PROXY and tick the external authoritative DHCP server box. In AUTHORITATIVE mode the zone controller would lease addresses against your router.',
  },
  [BOOT_CODE.noFullImage]: {
    code: BOOT_CODE.noFullImage,
    severity: 'error',
    stage: 'bridge-config',
    title: "No full-flavor discovery image is synced for this machine's architecture",
    remedy:
      'A physical machine boots the full brokkr-live image unless its live OS is set to brokkr-live-light, as virtual machines usually are. Add full to DISCOVERY_FLAVORS on the zone controller so it syncs the full image for this architecture.',
  },
  [BOOT_CODE.poolExhausted]: {
    code: BOOT_CODE.poolExhausted,
    severity: 'error',
    stage: 'dhcp',
    title: 'The pool has no free address',
    remedy:
      'The zone controller heard the PXE request but every address in the prefix DHCP ranges is leased or reserved. Widen the IP range on that prefix, or add one, on the hub IPAM IP ranges page; the zone controller leases only addresses inside an active range.',
  },
  [BOOT_CODE.nak]: {
    code: BOOT_CODE.nak,
    severity: 'error',
    stage: 'dhcp',
    title: 'The zone controller refused the address request',
    remedy:
      'The machine asked for an address the zone controller will not grant: one outside the prefix, one held by another machine, or one excluded from the pool. A machine that kept a stale lease retries on its own; if the refusal repeats, check the prefix IP ranges and reservations on the hub IPAM pages.',
  },
  [BOOT_CODE.imageDownloadFailed]: {
    code: BOOT_CODE.imageDownloadFailed,
    severity: 'error',
    stage: 'chain',
    title: 'Fetched the boot script but could not download the boot image',
    remedy:
      'iPXE ran the chain script, so DHCP and the chainloader are fine; the kernel, initrd or ISO download failed. Read the machine console for the failed download, then check that the zone controller has synced the discovery images for this architecture and that the machine can reach the zone controller HTTP address the chain script names.',
  },
  [BOOT_CODE.liveOsNoNetwork]: {
    code: BOOT_CODE.liveOsNoNetwork,
    severity: 'error',
    stage: 'live-os',
    title: 'The live OS booted without a usable network',
    remedy:
      'The netplan the zone controller rendered fell back to DHCP on a prefix that serves none, or the prefix has no gateway. Assign the device an address on the prefix through a cabled NIC, set a DHCP mode on the prefix DHCP settings, or add a gateway to the prefix on the hub IPAM prefix page.',
  },
  [BOOT_CODE.liveOsNeverReachedBridge]: {
    code: BOOT_CODE.liveOsNeverReachedBridge,
    severity: 'error',
    stage: 'chain',
    title: 'The discovery image was served but the OS never reached the zone controller',
    remedy:
      'Open the machine console for the boot error. A virtual machine needs its live OS set to brokkr-live-light so the zone controller serves the light image it can boot. A physical machine needs the full brokkr-live image: add full to DISCOVERY_FLAVORS on the zone controller.',
  },
  [BOOT_CODE.identityClaimed]: {
    code: BOOT_CODE.identityClaimed,
    severity: 'error',
    stage: 'identity',
    title: 'This machine is already recorded as a device',
    remedy:
      'The hub still records an identity this machine reports (its system UUID or a MAC) as another device, so the zone controller booted it as that device instead of discovering it. If that device was deleted, the hub has not withdrawn its zone controller record yet: wait a minute for the reconciler, or delete the device again from the hub. If the device is live, it does not need enrichment; open it on the hub instead.',
  },
  [BOOT_CODE.imageNeverFetched]: {
    code: BOOT_CODE.imageNeverFetched,
    severity: 'error',
    stage: 'chain',
    title: 'The live OS reached the zone controller but never downloaded the discovery image',
    remedy:
      "Read the machine's serial console for the initramfs download attempts and their curl exit codes. Confirm the zone controller serves the image from the zone controller host, and check that the machine has memory for the image plus the initrds and that large transfers pass between the machine and the zone controller.",
  },
  [BOOT_CODE.addressNotOnNic]: {
    code: BOOT_CODE.addressNotOnNic,
    severity: 'error',
    stage: 'onboarding',
    title: "The device's address is not tied to a NIC",
    remedy:
      'The address sits on an interface row with no MAC while another interface carries the MAC, so the netplan the hub renders cannot match it. Re-run discovery, or repair the interface rows on the hub device page so the MAC-bearing interface holds the address.',
  },
  [BOOT_CODE.phoneHomeExpired]: {
    code: BOOT_CODE.phoneHomeExpired,
    severity: 'error',
    stage: 'onboarding',
    title: 'The installed OS never phoned home',
    remedy:
      'Check the netplan the deploy payload carried and the device address rows (ONB-01), the phone-home endpoint the zone controller handed out, and the machine console from the hub server page.',
  },
} satisfies Record<BootCode, BootCodeSpec>;

export const BOOT_CODES: Readonly<Record<BootCode, BootCodeSpec>> = Object.freeze(CODES);

const [first, ...rest] = Object.values(BOOT_CODE);
if (first === undefined) throw new Error('empty boot code registry');

export const BOOT_CODE_LIST: readonly [BootCode, ...BootCode[]] = [first, ...rest];

export interface BootFinding {
  code: BootCode;
  severity: BootSeverity;
  message: string;
}

export function bootCodeSpec(code: BootCode): BootCodeSpec {
  const spec = BOOT_CODES[code];
  if (spec === undefined) throw new Error(`unknown boot code ${JSON.stringify(code)}`);
  return spec;
}
