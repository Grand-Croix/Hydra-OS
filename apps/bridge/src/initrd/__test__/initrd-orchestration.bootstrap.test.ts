import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetAgentAuthConfigForTests } from '../../auth/agent-auth.config.js';
import { type AgentTokenCache, AgentTokenService } from '../../auth/agent-token.service.js';
import type { BridgeIpResolutionService } from '../../bridge-network/bridge-ip-resolution.service.js';
import type { NetplanAtomService } from '../../bridge-network/netplan-atom.service.js';
import type { RedisService } from '../../common/redis/redis.service.js';
import type { DeviceRecordService } from '../../device-record/device-record.service.js';
import { ContextLogger } from '../../logger/logger.service.js';
import { InitrdOrchestrationService } from '../initrd-orchestration.service.js';
import { resetInitrdConfigForTests } from '../initrd.config.js';

class MemoryTokenCache implements AgentTokenCache {
  readonly secrets = new Map<string, string>();
  private readonly locks = new Map<string, string>();

  async delete(key: string): Promise<number> {
    return this.secrets.delete(key) ? 1 : 0;
  }

  async secretSet(key: string, value: string): Promise<unknown> {
    this.secrets.set(key, value);
    return true;
  }

  async secretGet(key: string): Promise<string | null> {
    return this.secrets.get(key) ?? null;
  }

  async secretGetDel(key: string): Promise<string | null> {
    const value = this.secrets.get(key) ?? null;
    this.secrets.delete(key);
    return value;
  }

  async acquireLock(lockKey: string): Promise<string | null> {
    if (this.locks.has(lockKey)) return null;
    const token = randomUUID();
    this.locks.set(lockKey, token);
    return token;
  }

  async releaseLock(lockKey: string, token: string): Promise<boolean> {
    if (this.locks.get(lockKey) !== token) return false;
    this.locks.delete(lockKey);
    return true;
  }
}

const MAC_BUILD = 'brokkr-discovery-mac-aabbccddeeff.img';
const CLIENT_IP = '10.0.0.5';
const CACHED_IMAGE = Buffer.concat([Buffer.from('070701'), Buffer.alloc(1018, 0x41)]);

function makeRedis(): RedisService {
  const lease = JSON.stringify({
    ip: CLIENT_IP,
    mac: 'aa:bb:cc:dd:ee:ff',
    hostname: null,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
  });
  return {
    get: vi.fn(async (key: string) => {
      if (key === `dhcp:lease:${CLIENT_IP}`) return lease;
      if (key.startsWith('discovery:aa:bb:cc:dd:ee:ff:initrd:')) return CACHED_IMAGE.toString('base64');
      return null;
    }),
  } as unknown as RedisService;
}

function tokenFrom(appendix: Buffer | null): string {
  const match = /bootstrap\.token\0+([0-9a-f]+)\n/.exec(appendix?.toString('latin1') ?? '');
  if (match === null) throw new Error('no bootstrap token in appendix');
  return match[1] ?? '';
}

describe('InitrdOrchestrationService.resolveDownloadByPath — agent bootstrap appendix', () => {
  let root: string;
  let tokenCache: MemoryTokenCache;
  let tokens: AgentTokenService;
  let service: InitrdOrchestrationService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'initrd-bootstrap-'));
    process.env.PERSISTENT_STORAGE_PATH = root;
    delete process.env.AGENT_AUTH_BOOTSTRAP_ENABLED;
    resetInitrdConfigForTests();
    resetAgentAuthConfigForTests();
    tokenCache = new MemoryTokenCache();
    tokens = new AgentTokenService(tokenCache, new ContextLogger(), { bootstrapTtlS: 900 });
    service = new InitrdOrchestrationService(
      makeRedis(),
      {} as DeviceRecordService,
      {} as NetplanAtomService,
      {} as BridgeIpResolutionService,
      tokens,
      vi.fn(async () => false),
    );
  });

  afterEach(async () => {
    delete process.env.PERSISTENT_STORAGE_PATH;
    delete process.env.AGENT_AUTH_BOOTSTRAP_ENABLED;
    resetInitrdConfigForTests();
    resetAgentAuthConfigForTests();
    await rm(root, { recursive: true, force: true });
  });

  it('serves the cached image unchanged and appends a bootstrap token for its MAC', async () => {
    const result = await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'GET');

    expect(result.initrdFile).not.toBeNull();
    expect((await readFile(result.initrdFile ?? '')).equals(CACHED_IMAGE)).toBe(true);
    const token = tokenFrom(result.appendix);
    expect(CACHED_IMAGE.toString('latin1')).not.toContain(token);
    expect(await tokens.consumeBootstrap(token)).toMatchObject({
      kind: 'bootstrap',
      grants: 'discovery',
      subjectId: 'aa:bb:cc:dd:ee:ff',
    });
  });

  it('mints a fresh token on every GET and the newer one supersedes the older', async () => {
    const first = tokenFrom((await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'GET')).appendix);
    const second = tokenFrom((await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'GET')).appendix);

    expect(second).not.toBe(first);
    expect(await tokens.consumeBootstrap(first)).toBeNull();
    expect(await tokens.consumeBootstrap(second)).not.toBeNull();
  });

  it('mints nothing and appends nothing for HEAD', async () => {
    const live = tokenFrom((await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'GET')).appendix);
    const keysBefore = [...tokenCache.secrets.keys()];

    const head = await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'HEAD');

    expect(head.initrdFile).not.toBeNull();
    expect(head.appendix).toBeNull();
    expect([...tokenCache.secrets.keys()]).toEqual(keysBefore);
    expect(await tokens.consumeBootstrap(live)).not.toBeNull();
  });

  it('refuses a stale image when this request could not prepare one', async () => {
    const stale = vi.spyOn(service, 'createServingService').mockResolvedValue({
      buildDeviceInitrdOnDemand: vi.fn(async () => ({ ready: false, grant: null })),
      findInitrdFile: vi.fn(async () => join(root, MAC_BUILD)),
      scheduleDelayedCleanup: vi.fn(() => undefined),
    } as never);

    const result = await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'GET');

    expect(stale).toHaveBeenCalledTimes(1);
    expect(result.initrdFile).toBeNull();
    expect(result.appendix).toBeNull();
    expect(tokenCache.secrets.size).toBe(0);
  });

  it('appends nothing when bootstrap images are off', async () => {
    process.env.AGENT_AUTH_BOOTSTRAP_ENABLED = 'false';
    resetAgentAuthConfigForTests();

    const result = await service.resolveDownloadByPath('job', MAC_BUILD, CLIENT_IP, 'GET');

    expect(result.appendix).toBeNull();
    expect(tokenCache.secrets.size).toBe(0);
  });

  it('appends nothing to a standard image', async () => {
    const result = await service.resolveDownloadByPath('job', 'brokkr-live.img', CLIENT_IP, 'GET');

    expect(result.appendix).toBeNull();
    expect(tokenCache.secrets.size).toBe(0);
  });
});
