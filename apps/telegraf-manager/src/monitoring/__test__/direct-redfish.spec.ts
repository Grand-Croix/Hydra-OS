import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import { MonitoringTierTracker } from '@repo/monitoring-common';
import { MockAgent } from 'undici';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { BmcCredentials, BridgeProxyClient } from '../../bridge/bridge-proxy.client';
import { BmcCredentialCache, DirectRedfishProbeClient, buildBmcDispatcher } from '../direct-redfish';

const ORIGINAL: BmcCredentials = { bmcIp: '10.0.0.5', username: 'admin', password: 'old' };
const ROTATED: BmcCredentials = { bmcIp: '10.0.0.5', username: 'admin', password: 'new' };

function basic(creds: BmcCredentials): string {
  return `Basic ${Buffer.from(`${creds.username}:${creds.password}`).toString('base64')}`;
}

function opts(signal?: AbortSignal) {
  return { username: '', password: '', jobId: 'dev-1', signal };
}

describe('DirectRedfishProbeClient', () => {
  let agent: MockAgent;
  let bridge: { bmcCredentials: Mock<BridgeProxyClient['bmcCredentials']> };
  let tiers: MonitoringTierTracker;
  let probe: DirectRedfishProbeClient;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    bridge = {
      bmcCredentials: vi.fn<BridgeProxyClient['bmcCredentials']>(async (_id, refresh) =>
        refresh ? ROTATED : ORIGINAL,
      ),
    };
    tiers = new MonitoringTierTracker();
    probe = new DirectRedfishProbeClient(new BmcCredentialCache(bridge), tiers, agent);
  });

  it('reads the BMC directly with the bridge-supplied creds', async () => {
    agent
      .get('https://10.0.0.5')
      .intercept({ path: '/redfish/v1/Chassis/1', headers: { authorization: basic(ORIGINAL) } })
      .reply(200, { Id: '1' });

    expect(await probe.get('', '/redfish/v1/Chassis/1', opts())).toEqual({ Id: '1' });
    expect(bridge.bmcCredentials).toHaveBeenCalledWith('dev-1', false);
    expect(probe.authRejected).toBe(false);
  });

  it('refreshes the creds and retries once when the BMC rejects them', async () => {
    const pool = agent.get('https://10.0.0.5');
    pool.intercept({ path: '/redfish/v1/', headers: { authorization: basic(ORIGINAL) } }).reply(401, {});
    pool.intercept({ path: '/redfish/v1/', headers: { authorization: basic(ROTATED) } }).reply(200, { Id: 'root' });

    expect(await probe.get('', '/redfish/v1/', opts())).toEqual({ Id: 'root' });
    expect(bridge.bmcCredentials).toHaveBeenLastCalledWith('dev-1', true);
    expect(probe.authRejected).toBe(false);
  });

  it('trips authRejected and demotes the device after repeated rejections', async () => {
    agent.get('https://10.0.0.5').intercept({ path: '/redfish/v1/' }).reply(401, {}).times(6);

    for (let i = 0; i < 3; i++) expect(await probe.get('', '/redfish/v1/', opts())).toBeNull();

    expect(probe.authRejected).toBe(true);
    expect(tiers.tierOf('dev-1', Date.now(), 300_000)).toBe('unauthorized');
  });

  it('skips the BMC entirely when the bridge has no creds', async () => {
    bridge.bmcCredentials.mockResolvedValue(null);

    for (let i = 0; i < 3; i++) expect(await probe.get('', '/redfish/v1/', opts())).toBeNull();
    expect(tiers.tierOf('dev-1', Date.now(), 300_000)).toBe('full');
  });

  it('suspends a device whose BMC stops answering', async () => {
    agent.get('https://10.0.0.5').intercept({ path: '/redfish/v1/' }).replyWithError(new Error('ECONNRESET')).times(3);

    for (let i = 0; i < 3; i++) expect(await probe.get('', '/redfish/v1/', opts())).toBeNull();

    expect(tiers.tierOf('dev-1', Date.now(), 300_000)).toBe('suspended');
  });

  it('does not count its own scrape deadline against the BMC', async () => {
    const aborted = AbortSignal.abort();

    for (let i = 0; i < 3; i++) expect(await probe.get('', '/redfish/v1/', opts(aborted))).toBeNull();

    expect(tiers.tierOf('dev-1', Date.now(), 300_000)).toBe('full');
  });

  it('returns null for a non-2xx body', async () => {
    agent.get('https://10.0.0.5').intercept({ path: '/redfish/v1/Chassis/9' }).reply(404, { error: 'missing' });

    expect(await probe.get('', '/redfish/v1/Chassis/9', opts())).toBeNull();
    expect(probe.authRejected).toBe(false);
  });
});

describe('BmcCredentialCache', () => {
  it('shares one bridge lookup across a scrape and reloads after the ttl', async () => {
    let now = 0;
    const bridge = { bmcCredentials: vi.fn<BridgeProxyClient['bmcCredentials']>(async () => ORIGINAL) };
    const cache = new BmcCredentialCache(bridge, () => now);

    await Promise.all([cache.get('dev-1'), cache.get('dev-1'), cache.get('dev-1')]);
    expect(bridge.bmcCredentials).toHaveBeenCalledTimes(1);

    now += 5 * 60 * 1000;
    await cache.get('dev-1');
    expect(bridge.bmcCredentials).toHaveBeenCalledTimes(2);
  });

  it("drops a departed device's secret once its ttl passes instead of holding it until restart", async () => {
    let now = 0;
    const cache = new BmcCredentialCache({ bmcCredentials: async () => ORIGINAL }, () => now);

    await cache.get('departed');
    now += 5 * 60 * 1000;
    await cache.get('dev-1');

    expect([...cache['entries'].keys()]).toEqual(['dev-1']);
  });

  it('asks again on the next call when the bridge had nothing', async () => {
    const bridge = {
      bmcCredentials: vi
        .fn<BridgeProxyClient['bmcCredentials']>()
        .mockResolvedValueOnce(null)
        .mockResolvedValue(ORIGINAL),
    };
    const cache = new BmcCredentialCache(bridge);

    expect(await cache.get('dev-1')).toBeNull();
    expect(await cache.get('dev-1')).toEqual(ORIGINAL);
  });
});

// a real tls handshake, not a MockAgent: the opt-in only matters if it actually refuses a self-signed bmc
describe('DirectRedfishProbeClient tls verification', () => {
  const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name));
  let server: Server;
  let address: string;

  beforeAll(async () => {
    server = createServer(
      { cert: fixture('bmc-self-signed.crt'), key: fixture('bmc-self-signed-key.txt') },
      (_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end('{"Id":"1"}');
      },
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const bound = server.address();
    address = `127.0.0.1:${typeof bound === 'object' && bound !== null ? bound.port : 0}`;
  });

  afterAll(() => {
    server.close();
  });

  const clientFor = (tlsVerify: boolean) =>
    new DirectRedfishProbeClient(
      new BmcCredentialCache({ bmcCredentials: async () => ({ bmcIp: address, username: 'u', password: 'p' }) }),
      new MonitoringTierTracker(),
      buildBmcDispatcher(tlsVerify),
    );

  it('reads a self-signed bmc with verification off, the fleet default', async () => {
    expect(await clientFor(false).get('', '/redfish/v1/', opts())).toEqual({ Id: '1' });
  });

  it('refuses a self-signed bmc with REDFISH_TLS_VERIFY on and says why at warning level', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    expect(await clientFor(true).get('', '/redfish/v1/', opts())).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('certificate verification failed'));
    warn.mockRestore();
  });
});
