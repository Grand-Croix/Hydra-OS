import { createSocket } from 'node:dgram';
import { lookup } from 'node:dns/promises';
import { isIP, isIPv4 } from 'node:net';
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';
import { getErrorMessage } from '../common/error-utils';

import { URL } from 'node:url';

import { Injectable } from '@nestjs/common';
import { intToIpv4, ipInCidr, ipv4ToInt, isRoutableUnicastIpv4, networkBase } from '@repo/utils';

import { getLogger } from '../logger/logger.service';

const DEFAULT_ZCTRL_URL = 'https://brokkr.lan';

export class ZctrlIpResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZctrlIpResolutionError';
  }
}

export interface NetworkInterface {
  name: string;
  ip: string;
  netmask: string;
  prefix: number;
  network: string;
  isPrimary: boolean;
  interfaceType: string;
}

export interface AppConfigProvider {
  readonly zctrlUrl: string | null;
}

export interface NetplanAddressExtractor {
  extract(netplanYaml: string): string[];
}

export interface DeviceZctrlIp {
  ip: string;
  authoritative: boolean;
}

export interface ZctrlIpResolutionDeps {
  jobId?: string;
  appConfig?: AppConfigProvider;
  netplanAddressExtractor: NetplanAddressExtractor;
  interfaceDiscovery?: () => NetworkInterface[];
  egressSourceIpFn?: (targetIp: string) => Promise<string | null>;
  requestClientIpProvider?: (() => string | null) | null;
  hostnameResolver?: ((hostname: string) => Promise<string> | string) | null;
}

export function classifyInterfaceType(name: string): string {
  if (name.startsWith('eth') || name.startsWith('ens') || name.startsWith('enp')) return 'physical';
  if (name.startsWith('docker') || name.startsWith('br-')) return 'container';
  return 'other';
}

export function discoverIpv4Interfaces(
  enumerate: () => NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces,
): NetworkInterface[] {
  const interfaces: NetworkInterface[] = [];
  for (const [name, entries] of Object.entries(enumerate())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4') continue;
      const ip = entry.address;
      const prefix = prefixFromNetmask(entry.netmask);
      if (prefix === null || !isRoutableUnicastIpv4(ip)) continue;
      interfaces.push({
        name,
        ip,
        netmask: entry.netmask,
        prefix,
        network: ipv4NetworkCidr(ip, prefix),
        isPrimary: interfaces.length === 0,
        interfaceType: classifyInterfaceType(name),
      });
    }
  }
  return interfaces;
}

const NON_CLIENT_FACING_PREFIXES = ['lo', 'docker', 'br-', 'veth', 'cni', 'flannel', 'tun', 'wt', 'ipmi'];

export interface SelfInterfaceOptions {
  clientFacingOnly?: boolean;
}

export interface SelfPrimaryInterface {
  ip: string;
  netmask: string;
  prefix: number;
  network: string;
  broadcast: string;
}

export interface PoolRange {
  rangeStart: string;
  rangeEnd: string;
}

export function isClientFacingName(name: string): boolean {
  return !NON_CLIENT_FACING_PREFIXES.some((prefix) => name.toLowerCase().startsWith(prefix));
}

export function selfInterfaces(
  opts: SelfInterfaceOptions = {},
  discover: () => NetworkInterface[] = discoverIpv4Interfaces,
): NetworkInterface[] {
  const all = discover();
  if (!opts.clientFacingOnly) return all;
  const filtered = all.filter((iface) => isClientFacingName(iface.name));
  return filtered.map((iface, index) => ({ ...iface, isPrimary: index === 0 }));
}

export function resolveServiceInterfaces(
  discover: () => NetworkInterface[] = discoverIpv4Interfaces,
): NetworkInterface[] {
  return selfInterfaces({ clientFacingOnly: true }, discover);
}

export function selfPrimary(
  opts: SelfInterfaceOptions = {},
  discover: () => NetworkInterface[] = discoverIpv4Interfaces,
): SelfPrimaryInterface | null {
  const interfaces = selfInterfaces(opts, discover);
  const primary = interfaces.find((iface) => iface.isPrimary) ?? interfaces[0];
  if (!primary) return null;
  const broadcast = ipv4Broadcast(primary.ip, primary.prefix);
  if (broadcast === null) return null;
  return {
    ip: primary.ip,
    netmask: primary.netmask,
    prefix: primary.prefix,
    network: primary.network,
    broadcast,
  };
}

export function deriveDefaultPool(primary: SelfPrimaryInterface): PoolRange | null {
  if (primary.prefix !== 24) return null;
  const ipInt = ipv4ToInt(primary.ip);
  if (ipInt === null) return null;
  const mask = (0xffffffff << (32 - 24)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  return {
    rangeStart: intToIpv4((network + 1) >>> 0),
    rangeEnd: intToIpv4((broadcast - 1) >>> 0),
  };
}

function ipv4Broadcast(addr: string, prefix: number): string | null {
  const ipInt = ipv4ToInt(addr);
  if (ipInt === null) return null;
  if (prefix === 0) return '255.255.255.255';
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  return intToIpv4(broadcast);
}

export function egressSourceIp(targetIp: string): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    let done = false;
    const finish = (result: string | null): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch (error) {
        void getLogger().debug(`Egress probe socket close failed: ${getErrorMessage(error)}`);
      }
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 1000);
    socket.on('error', () => finish(null));
    try {
      socket.connect(1, targetIp, () => {
        try {
          finish(socket.address().address);
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

@Injectable()
export class ZctrlIpResolutionService {
  readonly jobId: string;
  private readonly appConfig: AppConfigProvider;
  private readonly netplanAddressExtractor: NetplanAddressExtractor;
  private readonly interfaceDiscovery: () => NetworkInterface[];
  private readonly egressSourceIpFn: (targetIp: string) => Promise<string | null>;
  private readonly requestClientIpProvider: (() => string | null) | null;
  private readonly hostnameResolver: ((hostname: string) => Promise<string> | string) | null;

  constructor(deps: ZctrlIpResolutionDeps) {
    this.jobId = deps.jobId ?? '';
    this.appConfig = deps.appConfig ?? { zctrlUrl: null };
    this.netplanAddressExtractor = deps.netplanAddressExtractor;
    this.interfaceDiscovery = deps.interfaceDiscovery ?? discoverIpv4Interfaces;
    this.egressSourceIpFn = deps.egressSourceIpFn ?? egressSourceIp;
    this.requestClientIpProvider = deps.requestClientIpProvider ?? null;
    this.hostnameResolver = deps.hostnameResolver ?? null;
  }

  async getZctrlIpForDevice(netplanYaml: string): Promise<string> {
    return (await this.resolveZctrlIpForDevice(netplanYaml)).ip;
  }

  async getZctrlIpForHostsFile(): Promise<string> {
    return (await this.resolveZctrlIpForDevice(null)).ip;
  }

  // Authoritative only when the IP was derived from this device (netplan overlap, direct membership, route probe).
  async resolveZctrlIpForDevice(netplanYaml: string | null): Promise<DeviceZctrlIp> {
    try {
      const interfaces = this.discoverLiveInterfaces();
      for (const deviceAddr of this.extractDeviceAddresses(netplanYaml)) {
        for (const iface of interfaces) {
          if (ipInCidr(deviceAddr, iface.network)) {
            void getLogger().debug(
              `Device address ${deviceAddr} overlaps zone controller interface ${iface.name} (${iface.ip}/${networkPrefix(iface.network)}); using ${iface.ip} for hosts file job=${this.jobId}`,
            );
            return { ip: iface.ip, authoritative: true };
          }
        }
      }

      const configured = this.appConfig.zctrlUrl;
      if (configured && configured !== DEFAULT_ZCTRL_URL) {
        void getLogger().debug(`BRIDGE_URL override: ${configured} (bypassing interface logic) job=${this.jobId}`);
        return { ip: await this.resolveZctrlUrlToIp(configured), authoritative: false };
      }

      if (interfaces.length === 0) throw new ZctrlIpResolutionError('No valid network interfaces found');

      const clientIp = this.getRequestContextClientIp();
      if (clientIp && isIP(clientIp) !== 0) {
        const direct = interfaces.find((iface) => ipInCidr(clientIp, iface.network));
        if (direct) {
          void getLogger().debug(`Same-network client: ${clientIp} → ${direct.ip} job=${this.jobId}`);
          return { ip: direct.ip, authoritative: true };
        }
        const srcIp = await this.probeEgressSourceIp(clientIp);
        if (srcIp && interfaces.some((iface) => iface.ip === srcIp)) {
          void getLogger().info(`Layer 3 routed client: ${clientIp} → ${srcIp} job=${this.jobId}`);
          return { ip: srcIp, authoritative: true };
        }
      }

      const primary = interfaces.find((iface) => iface.isPrimary) ?? interfaces[0];
      void getLogger().warning(
        `No device-derived zone controller IP for client ${clientIp ?? 'unknown'}; using primary ${primary.ip} job=${this.jobId}`,
      );
      return { ip: primary.ip, authoritative: false };
    } catch (error) {
      void getLogger().error(
        `Failed to resolve zone controller IP for device: ${getErrorMessage(error)} job=${this.jobId}`,
      );
      return { ip: '127.0.0.1', authoritative: false };
    }
  }

  private discoverLiveInterfaces(): NetworkInterface[] {
    try {
      return this.interfaceDiscovery();
    } catch (error) {
      void getLogger().warning(`Live interface discovery failed: ${getErrorMessage(error)} job=${this.jobId}`);
      return [];
    }
  }

  private extractDeviceAddresses(netplanYaml: string | null): string[] {
    if (!netplanYaml) return [];
    try {
      return this.netplanAddressExtractor.extract(netplanYaml);
    } catch (error) {
      void getLogger().warning(`Device netplan address extraction failed: ${getErrorMessage(error)} job=${this.jobId}`);
      return [];
    }
  }

  private async probeEgressSourceIp(clientIp: string): Promise<string | null> {
    try {
      return await this.egressSourceIpFn(clientIp);
    } catch (error) {
      void getLogger().warning(`Route analysis failed for ${clientIp}: ${getErrorMessage(error)} job=${this.jobId}`);
      return null;
    }
  }

  private async resolveZctrlUrlToIp(zctrlUrl: string): Promise<string> {
    try {
      const hostname = parseUrlHostname(zctrlUrl);
      if (!hostname) {
        void getLogger().warning(`Could not parse hostname from zone controller URL: ${zctrlUrl} job=${this.jobId}`);
        return zctrlUrl;
      }
      if (isIP(hostname) !== 0) {
        void getLogger().debug(`Zone controller URL hostname is already an IP: ${hostname} job=${this.jobId}`);
        return hostname;
      }
      void getLogger().debug(`Resolving FQDN to IP: ${hostname} job=${this.jobId}`);
      const resolved =
        this.hostnameResolver !== null
          ? await this.hostnameResolver(hostname)
          : (await lookup(hostname, { family: 4 })).address;
      void getLogger().info(`Resolved ${hostname} → ${resolved} job=${this.jobId}`);
      return resolved;
    } catch (error) {
      void getLogger().warning(
        `Failed to resolve zone controller URL ${zctrlUrl} to IP: ${getErrorMessage(error)} job=${this.jobId}`,
      );
      return parseUrlHostname(zctrlUrl) ?? zctrlUrl;
    }
  }

  private getRequestContextClientIp(): string | null {
    if (this.requestClientIpProvider === null) return null;
    try {
      return this.requestClientIpProvider();
    } catch {
      return null;
    }
  }
}

export function createZctrlIpResolutionService(deps: ZctrlIpResolutionDeps): ZctrlIpResolutionService {
  return new ZctrlIpResolutionService(deps);
}

function networkPrefix(network: string): string {
  const slash = network.indexOf('/');
  return slash === -1 ? '' : network.slice(slash + 1);
}

function parseUrlHostname(value: string): string | null {
  try {
    const hostname = new URL(value).hostname;
    if (!hostname) return null;
    if (hostname.startsWith('[') && hostname.endsWith(']')) return hostname.slice(1, -1);
    return hostname;
  } catch {
    return null;
  }
}

function ipv4NetworkCidr(addr: string, prefix: number): string {
  const network = networkBase(`${addr}/${prefix}`);
  if (network === null) return `${addr}/${prefix}`;
  return `${intToIpv4(network)}/${prefix}`;
}

function prefixFromNetmask(netmask: string): number | null {
  if (!isIPv4(netmask)) return null;
  const value = ipv4ToInt(netmask);
  if (value === null) return null;
  if (value === 0) return 0;
  const inverted = (~value >>> 0) + 1;
  if ((inverted & (inverted - 1)) !== 0) return null;
  let prefix = 0;
  let probe = value;
  while (probe !== 0) {
    prefix += probe & 1;
    probe >>>= 1;
  }
  return prefix;
}
