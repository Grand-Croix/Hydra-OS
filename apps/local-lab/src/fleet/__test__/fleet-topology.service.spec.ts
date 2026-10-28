import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FleetConfig, FleetNodeEffective } from '@repo/local-lab-contract';
import { FleetTopologyService } from '../fleet-topology.service';

const svc = () => new FleetTopologyService({} as never, {} as never, {} as never);

describe('FleetTopologyService.bakedChainUrl — D3 bake-stamp read', () => {
  const SAVED = process.env.LOCAL_IPXE_BUILDS_DIR;
  let dir: string;

  const bakedChainUrl = (svc: FleetTopologyService): string | null =>
    (svc as unknown as { bakedChainUrl(): string | null }).bakedChainUrl();

  const writeStamp = (contents: string): void => writeFileSync(join(dir, '.chain-stamp.json'), contents);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lab-chainstamp-'));
    process.env.LOCAL_IPXE_BUILDS_DIR = dir;
  });
  afterEach(() => {
    if (SAVED === undefined) delete process.env.LOCAL_IPXE_BUILDS_DIR;
    else process.env.LOCAL_IPXE_BUILDS_DIR = SAVED;
  });

  it('returns chain_base_url from a valid stamp', () => {
    writeStamp(JSON.stringify({ chain_base_url: 'http://198.51.100.14:8000', built_at: 1 }));
    expect(bakedChainUrl(svc())).toBe('http://198.51.100.14:8000');
  });

  it('returns null when the stamp file is missing', () => {
    expect(bakedChainUrl(svc())).toBeNull();
  });

  it('returns null on corrupt JSON', () => {
    writeStamp('{ not json');
    expect(bakedChainUrl(svc())).toBeNull();
  });

  it('returns null when chain_base_url is not a string', () => {
    writeStamp(JSON.stringify({ chain_base_url: 42 }));
    expect(bakedChainUrl(svc())).toBeNull();
  });

  it('returns null when chain_base_url is absent', () => {
    writeStamp(JSON.stringify({ built_at: 1 }));
    expect(bakedChainUrl(svc())).toBeNull();
  });
});

describe('FleetTopologyService.isIpxeBakedFor — bake completeness', () => {
  const SAVED = process.env.LOCAL_IPXE_BUILDS_DIR;
  const CHAIN = 'http://198.51.100.14:8000';
  let dir: string;

  const writeStamp = (url: string): void =>
    writeFileSync(join(dir, '.chain-stamp.json'), JSON.stringify({ chain_base_url: url }));
  const writeBinaries = (arches: string[]): void => {
    for (const arch of arches) {
      mkdirSync(join(dir, arch), { recursive: true });
      writeFileSync(join(dir, arch, 'snponly.efi'), 'efi');
    }
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lab-ipxe-builds-'));
    process.env.LOCAL_IPXE_BUILDS_DIR = dir;
  });
  afterEach(() => {
    if (SAVED === undefined) delete process.env.LOCAL_IPXE_BUILDS_DIR;
    else process.env.LOCAL_IPXE_BUILDS_DIR = SAVED;
  });

  it('is baked when every arch binary exists and the stamp names the chain url', () => {
    writeBinaries(['amd64', 'arm64']);
    writeStamp(CHAIN);
    expect(svc().isIpxeBakedFor(CHAIN)).toBe(true);
  });

  it('is not baked when one arch binary is missing', () => {
    writeBinaries(['amd64']);
    writeStamp(CHAIN);
    expect(svc().isIpxeBakedFor(CHAIN)).toBe(false);
  });

  it('is not baked when the stamp names another chain url', () => {
    writeBinaries(['amd64', 'arm64']);
    writeStamp('http://198.51.100.99:8000');
    expect(svc().isIpxeBakedFor(CHAIN)).toBe(false);
  });

  it('is not baked when the stamp is missing', () => {
    writeBinaries(['amd64', 'arm64']);
    expect(svc().isIpxeBakedFor(CHAIN)).toBe(false);
  });
});

describe('FleetTopologyService.hostFacts — host-info shape', () => {
  const hostFacts = () =>
    new FleetTopologyService(
      {} as never,
      { fleetConfig: () => ({ network: { cidr: '192.168.200.0/24' }, defaults: {}, nodes: {} }) } as never,
      {} as never,
    ).hostFacts();

  it('exposes exactly os, arch and passthrough support, with no lan ip', () => {
    expect(Object.keys(hostFacts()).sort()).toEqual(['arch', 'os', 'passthroughSupported']);
  });

  it('omits the lan ip field entirely', () => {
    expect(hostFacts()).not.toHaveProperty('lanIp');
  });
});

describe('FleetTopologyService.addSeededNodesConfig — names and counts by seed mode', () => {
  const node = (name: string, octet: number, over: Partial<FleetNodeEffective> = {}): FleetNodeEffective => ({
    name,
    zone: 'sim-zone',
    ipmi_mac: `52:54:00:bc:00:${octet.toString(16).padStart(2, '0')}`,
    data_mac: `52:54:00:da:00:${octet.toString(16).padStart(2, '0')}`,
    cpus: null,
    memory_mb: null,
    disk_gb: null,
    arch: null,
    disks: [],
    passthrough: [],
    nics: [],
    data_mtu: null,
    network_type: null,
    ip: null,
    bmc_ip: null,
    bmc: null,
    effective_ip: null,
    effective_bmc_ip: null,
    effective_cpus: 2,
    effective_memory_mb: 2048,
    effective_disk_gb: 40,
    ...over,
  });
  const config = (nodes: FleetNodeEffective[]): FleetConfig => ({
    source: 'default',
    planes: { vm: true, baremetal: false },
    baremetal: { nics: [], arch: 'amd64', nodes: [] },
    bakedChainUrl: null,
    nodes,
    zones: ['sim-zone'],
    network: {
      name: 'brokkr-net',
      cidr: '192.168.200.0/24',
      bmcCidr: '192.168.105.0/24',
      domain: 'sim.local',
      dhcp: false,
      renderedNetplan: false,
    },
    tombstones: [],
    bmcDefaults: { username: 'admin', password: 'admin' },
    defaults: { cpus: null, memory_mb: null, disk_gb: null, arch: null },
  });
  const service = (nodes: FleetNodeEffective[]) => {
    const s = svc();
    vi.spyOn(s, 'getConfig').mockResolvedValue(config(nodes));
    const put = vi.spyOn(s, 'putConfig').mockReturnValue([]);
    return { s, put };
  };

  it('names discoverable nodes disc-N, writes seed none and counts only that mode as existing', async () => {
    const { s, put } = service([node('gpu-1', 1), node('onb-1', 2, { seed: 'commissioning' })]);

    expect(await s.addSeededNodesConfig('none')).toEqual({ added: ['disc-1', 'disc-2'], existing: 0 });

    const written = put.mock.calls[0][0].nodes;
    expect(written.slice(-2).map((n) => [n.name, n.seed, n.seed_as_server])).toEqual([
      ['disc-1', 'none', undefined],
      ['disc-2', 'none', undefined],
    ]);
    expect(written.slice(-2).map((n) => n.ipmi_mac)).toEqual(['52:54:00:bc:00:03', '52:54:00:bc:00:04']);
  });

  it('counts the deprecated alias as a commissioning node and is a no-op at two', async () => {
    const { s, put } = service([node('onb-1', 1, { seed_as_server: false }), node('onb-2', 2, { seed: 'commissioning' })]);

    expect(await s.addSeededNodesConfig('commissioning')).toEqual({ added: [], existing: 2 });
    expect(put).not.toHaveBeenCalled();
  });

  it('does not count commissioning nodes toward the discoverable quota', async () => {
    const { s } = service([node('onb-1', 1, { seed: 'commissioning' }), node('onb-2', 2, { seed: 'commissioning' })]);

    expect((await s.addSeededNodesConfig('none')).added).toEqual(['disc-1', 'disc-2']);
  });
});
