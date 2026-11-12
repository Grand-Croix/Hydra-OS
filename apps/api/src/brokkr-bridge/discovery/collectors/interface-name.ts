import { ghwNetNicSchema, ghwNetSchema } from './ghw_net/ghw_net.schema';
import { ipASchema, ipInterfaceSchema } from './ip_a/ip_a.schema';

export type InterfaceNameResolver = (name: string) => string;

// detect bmc usb nic
export function isUsbIpmiNicName(name: string): boolean {
  return /^enx[0-9a-f]{12}$/i.test(name);
}

// every name a NIC answers to (kernel name, udev altnames) -> its kernel name, the one its row carries.
// never an altname: the live initramfs cannot rename a NIC onto one, so the device could not boot Brokkr Live
export function buildInterfaceNameMap(rawIpA: unknown): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  const ipA = ipASchema.safeParse(rawIpA);
  if (!ipA.success) return map;
  for (const entry of ipA.data) {
    const parsed = ipInterfaceSchema.safeParse(entry);
    if (!parsed.success) continue;
    const { ifname, altnames } = parsed.data;
    map.set(ifname, ifname);
    for (const altname of altnames) if (altname) map.set(altname, ifname);
  }
  return map;
}

export function interfaceNameResolver(rawIpA: unknown): InterfaceNameResolver {
  const map = buildInterfaceNameMap(rawIpA);
  return (name) => map.get(name) ?? name;
}

/** NICs ghw_net's sysfs read flags virtual (docker0, veth, bridges); `ip -j a` can't tell them from hardware. */
export function virtualNicNames(rawGhwNet: unknown, resolve?: InterfaceNameResolver): Set<string> {
  const names = new Set<string>();
  const ghwNet = ghwNetSchema.safeParse(rawGhwNet);
  for (const raw of ghwNet.success ? ghwNet.data.network.nics : []) {
    const nic = ghwNetNicSchema.safeParse(raw);
    if (nic.success && nic.data.is_virtual) names.add(resolve?.(nic.data.name) ?? nic.data.name);
  }
  return names;
}
