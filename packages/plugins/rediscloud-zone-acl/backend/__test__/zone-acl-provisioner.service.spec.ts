import { randomBytes } from 'node:crypto';

import { getPluginConfigToken, PLUGIN_REQUEST_CONTEXT } from '@hydrahost/plugin-sdk';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { unwrapSecret, wrapSecret } from '../crypto';
import { RedisCloudApiClient } from '../rediscloud-api-client';
import { ZoneAclLedgerRepository } from '../zone-acl-ledger.repository';
import { ZoneAclProvisionerService } from '../zone-acl-provisioner.service';

vi.mock('../credentials', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../credentials')>();
  return {
    ...actual,
    generateSpokePassword: () => 'PLAINTEXT_PASSWORD',
    generateEncryptionKey: () => 'PLAINTEXT_ENC_KEY',
  };
});

const KEK_HEX = randomBytes(32).toString('hex');

const config = {
  apiKey: 'key',
  apiSecret: 'secret',
  apiBaseUrl: 'https://api.redislabs.com/v1',
  subscriptionName: 'sub',
  databaseName: 'db',
  kek: KEK_HEX,
};

function makeClient() {
  return {
    resolveSubscription: vi.fn().mockResolvedValue({ id: 1, planType: 'fixed' }),
    resolveDatabaseId: vi.fn().mockResolvedValue(2),
    createAclRule: vi.fn().mockResolvedValue(10),
    createAclRole: vi.fn().mockResolvedValue(20),
    createAclUser: vi.fn().mockResolvedValue(30),
    deleteAclUser: vi.fn().mockResolvedValue(undefined),
    deleteAclRole: vi.fn().mockResolvedValue(undefined),
    deleteAclRule: vi.fn().mockResolvedValue(undefined),
  };
}

function makeLedger() {
  return {
    findByZoneId: vi.fn().mockResolvedValue(null),
    listAll: vi.fn().mockResolvedValue([]),
    upsertProvisioned: vi.fn().mockResolvedValue(undefined),
    markTornDown: vi.fn().mockResolvedValue(undefined),
  };
}

function makeCtx() {
  return {
    userId: 'op-1',
    email: 'operator@example.com',
    firstName: 'Op',
    lastName: 'Erator',
    organizationId: 'org-1',
    role: 'Owner' as const,
    isInstanceOperator: true,
    authType: 'session' as const,
    requirePermission: vi.fn(),
    requireInstanceOperator: vi.fn(),
    requireSessionAuth: vi.fn(),
  };
}

async function makeService(
  client: ReturnType<typeof makeClient>,
  ledger: ReturnType<typeof makeLedger>,
  ctx: ReturnType<typeof makeCtx> = makeCtx(),
) {
  const moduleRef = await Test.createTestingModule({
    providers: [
      ZoneAclProvisionerService,
      { provide: RedisCloudApiClient, useValue: client },
      { provide: ZoneAclLedgerRepository, useValue: ledger },
      { provide: getPluginConfigToken('rediscloud-zone-acl'), useValue: config },
      { provide: PLUGIN_REQUEST_CONTEXT, useValue: ctx },
    ],
  }).compile();
  return moduleRef.get(ZoneAclProvisionerService);
}

const activeRow = {
  zoneId: 'z1',
  userId: '30',
  roleId: '20',
  ruleId: '10',
  wrappedPassword: 'w',
  wrappedEncKey: 'w',
  state: 'active' as const,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ZoneAclProvisionerService.provisionZone', () => {
  it('is a no-op when an active ledger row exists', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue(activeRow);
    const service = await makeService(client, ledger);

    await service.provisionZone('z1');

    expect(client.resolveSubscription).not.toHaveBeenCalled();
    expect(client.createAclRule).not.toHaveBeenCalled();
    expect(ledger.upsertProvisioned).not.toHaveBeenCalled();
  });

  it('uses a pre-resolved target without re-resolving', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    const service = await makeService(client, ledger);

    await service.provisionZone('z1', { subscriptionId: 7, databaseId: 8 });

    expect(client.resolveSubscription).not.toHaveBeenCalled();
    expect(client.resolveDatabaseId).not.toHaveBeenCalled();
    expect(client.createAclRole).toHaveBeenCalledWith('brokkr-spoke-z1', 'brokkr-spoke-z1', 7, 8);
  });

  it('resolves the target itself when none is passed', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    const service = await makeService(client, ledger);

    await service.provisionZone('z1');

    expect(client.resolveSubscription).toHaveBeenCalledExactlyOnceWith('sub');
    expect(client.resolveDatabaseId).toHaveBeenCalledExactlyOnceWith({ id: 1, planType: 'fixed' }, 'db');
    expect(client.createAclRole).toHaveBeenCalledWith('brokkr-spoke-z1', 'brokkr-spoke-z1', 1, 2);
  });

  it('re-provisions when a torn-down ledger row exists', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue({
      ...activeRow,
      state: 'torn_down',
      userId: null,
      roleId: null,
      ruleId: null,
      wrappedPassword: null,
      wrappedEncKey: null,
    });
    const service = await makeService(client, ledger);

    await service.provisionZone('z1');

    expect(client.createAclRule).toHaveBeenCalledWith('brokkr-spoke-z1', expect.stringContaining('~z1:*'));
    expect(client.createAclRole).toHaveBeenCalledWith('brokkr-spoke-z1', 'brokkr-spoke-z1', 1, 2);
    expect(client.createAclUser).toHaveBeenCalledWith('brokkr-spoke-z1', 'brokkr-spoke-z1', 'PLAINTEXT_PASSWORD');
    expect(ledger.upsertProvisioned).toHaveBeenCalledTimes(1);
    expect(ledger.upsertProvisioned.mock.calls[0][0]).toMatchObject({ zoneId: 'z1', userId: '30' });
  });

  it('creates rule then role then user, wraps both secrets, and upserts', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    const service = await makeService(client, ledger);

    await service.provisionZone('z1');

    const ruleOrder = client.createAclRule.mock.invocationCallOrder[0];
    const roleOrder = client.createAclRole.mock.invocationCallOrder[0];
    const userOrder = client.createAclUser.mock.invocationCallOrder[0];
    expect(ruleOrder).toBeLessThan(roleOrder);
    expect(roleOrder).toBeLessThan(userOrder);

    expect(client.createAclRule).toHaveBeenCalledWith('brokkr-spoke-z1', expect.stringContaining('~z1:*'));
    expect(client.createAclRole).toHaveBeenCalledWith('brokkr-spoke-z1', 'brokkr-spoke-z1', 1, 2);
    expect(client.createAclUser).toHaveBeenCalledWith('brokkr-spoke-z1', 'brokkr-spoke-z1', 'PLAINTEXT_PASSWORD');

    expect(ledger.upsertProvisioned).toHaveBeenCalledTimes(1);
    const upsertArg = ledger.upsertProvisioned.mock.calls[0][0];
    expect(upsertArg).toMatchObject({
      zoneId: 'z1',
      userId: '30',
      roleId: '20',
      ruleId: '10',
    });
    expect(unwrapSecret(KEK_HEX, 'z1', 'password', upsertArg.wrappedPassword)).toBe('PLAINTEXT_PASSWORD');
    expect(unwrapSecret(KEK_HEX, 'z1', 'encKey', upsertArg.wrappedEncKey)).toBe('PLAINTEXT_ENC_KEY');
    expect(upsertArg.wrappedPassword).not.toContain('PLAINTEXT_PASSWORD');
    expect(upsertArg.wrappedEncKey).not.toContain('PLAINTEXT_ENC_KEY');
  });

  it('deletes the created role and rule when createAclUser fails', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    client.createAclUser.mockRejectedValue(new Error('duplicate user name'));
    const service = await makeService(client, ledger);

    await expect(service.provisionZone('z1')).rejects.toThrow('duplicate user name');

    expect(client.deleteAclUser).not.toHaveBeenCalled();
    expect(client.deleteAclRole).toHaveBeenCalledWith(20);
    expect(client.deleteAclRule).toHaveBeenCalledWith(10);
    expect(ledger.upsertProvisioned).not.toHaveBeenCalled();
  });

  it('deletes the created user, role, and rule when the ledger upsert fails', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.upsertProvisioned.mockRejectedValue(new Error('db down'));
    const service = await makeService(client, ledger);

    await expect(service.provisionZone('z1')).rejects.toThrow('db down');

    expect(client.deleteAclUser).toHaveBeenCalledWith(30);
    expect(client.deleteAclRole).toHaveBeenCalledWith(20);
    expect(client.deleteAclRule).toHaveBeenCalledWith(10);

    const userOrder = client.deleteAclUser.mock.invocationCallOrder[0];
    const roleOrder = client.deleteAclRole.mock.invocationCallOrder[0];
    const ruleOrder = client.deleteAclRule.mock.invocationCallOrder[0];
    expect(userOrder).toBeLessThan(roleOrder);
    expect(roleOrder).toBeLessThan(ruleOrder);
  });

  it('does not delete anything when createAclRule fails', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    client.createAclRule.mockRejectedValue(new Error('rule boom'));
    const service = await makeService(client, ledger);

    await expect(service.provisionZone('z1')).rejects.toThrow('rule boom');

    expect(client.deleteAclUser).not.toHaveBeenCalled();
    expect(client.deleteAclRole).not.toHaveBeenCalled();
    expect(client.deleteAclRule).not.toHaveBeenCalled();
  });

  it('still surfaces the original error when compensation cleanup fails', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.upsertProvisioned.mockRejectedValue(new Error('db down'));
    client.deleteAclUser.mockRejectedValue(new Error('cleanup boom'));
    const service = await makeService(client, ledger);

    await expect(service.provisionZone('z1')).rejects.toThrow('db down');

    expect(client.deleteAclRole).toHaveBeenCalledWith(20);
    expect(client.deleteAclRule).toHaveBeenCalledWith(10);
  });

  it('never passes a plaintext secret to a logger call', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    const service = await makeService(client, ledger);
    const spy = vi.spyOn(service['logger'], 'log');

    await service.provisionZone('z1');

    for (const call of spy.mock.calls) {
      for (const arg of call) {
        expect(String(arg)).not.toContain('PLAINTEXT_PASSWORD');
        expect(String(arg)).not.toContain('PLAINTEXT_ENC_KEY');
        expect(String(arg)).not.toContain(KEK_HEX);
      }
    }
  });

  it('deletes only the created rule when createAclRole fails', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    client.createAclRole.mockRejectedValue(new Error('role boom'));
    const service = await makeService(client, ledger);

    await expect(service.provisionZone('z1')).rejects.toThrow('role boom');

    expect(client.deleteAclUser).not.toHaveBeenCalled();
    expect(client.deleteAclRole).not.toHaveBeenCalled();
    expect(client.deleteAclRule).toHaveBeenCalledWith(10);
    expect(ledger.upsertProvisioned).not.toHaveBeenCalled();
  });
});

describe('ZoneAclProvisionerService.resolveTarget', () => {
  it('resolves the subscription by name, then the database within it on that plan type', async () => {
    const client = makeClient();
    const service = await makeService(client, makeLedger());

    await expect(service.resolveTarget()).resolves.toEqual({ subscriptionId: 1, databaseId: 2 });

    expect(client.resolveSubscription).toHaveBeenCalledExactlyOnceWith('sub');
    expect(client.resolveDatabaseId).toHaveBeenCalledExactlyOnceWith({ id: 1, planType: 'fixed' }, 'db');
  });
});

describe('ZoneAclProvisionerService.deactivateZone', () => {
  it('deletes user, role, and rule then marks torn down', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue(activeRow);
    const service = await makeService(client, ledger);

    await service.deactivateZone('z1');

    expect(client.deleteAclUser).toHaveBeenCalledWith(30);
    expect(client.deleteAclRole).toHaveBeenCalledWith(20);
    expect(client.deleteAclRule).toHaveBeenCalledWith(10);
    expect(ledger.markTornDown).toHaveBeenCalledWith('z1');

    const userOrder = client.deleteAclUser.mock.invocationCallOrder[0];
    const roleOrder = client.deleteAclRole.mock.invocationCallOrder[0];
    const ruleOrder = client.deleteAclRule.mock.invocationCallOrder[0];
    expect(userOrder).toBeLessThan(roleOrder);
    expect(roleOrder).toBeLessThan(ruleOrder);
  });

  it('is a no-op when the ledger row is absent or already torn down', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue(null);
    const service = await makeService(client, ledger);

    await service.deactivateZone('z1');

    expect(client.deleteAclUser).not.toHaveBeenCalled();
    expect(ledger.markTornDown).not.toHaveBeenCalled();
  });
});

describe('ZoneAclProvisionerService.fetchCredential', () => {
  it('unwraps the stored password and encryption key for an active zone', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue({
      ...activeRow,
      wrappedPassword: wrapSecret(KEK_HEX, 'z1', 'password', 'PLAINTEXT_PASSWORD'),
      wrappedEncKey: wrapSecret(KEK_HEX, 'z1', 'encKey', 'PLAINTEXT_ENC_KEY'),
    });
    const service = await makeService(client, ledger);

    await expect(service.fetchCredential('z1')).resolves.toEqual({
      zoneId: 'z1',
      userName: 'brokkr-spoke-z1',
      password: 'PLAINTEXT_PASSWORD',
      encryptionKey: 'PLAINTEXT_ENC_KEY',
    });
  });

  it('audits the disclosure with the actor identity and zone but never the plaintext secret', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue({
      ...activeRow,
      wrappedPassword: wrapSecret(KEK_HEX, 'z1', 'password', 'PLAINTEXT_PASSWORD'),
      wrappedEncKey: wrapSecret(KEK_HEX, 'z1', 'encKey', 'PLAINTEXT_ENC_KEY'),
    });
    const service = await makeService(client, ledger, makeCtx());
    const spy = vi.spyOn(service['logger'], 'log');

    await service.fetchCredential('z1');

    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0][0]);
    expect(line).toContain('z1');
    expect(line).toContain('op-1');
    expect(line).toContain('operator@example.com');
    expect(line).toContain('session');
    expect(line).not.toContain('PLAINTEXT_PASSWORD');
    expect(line).not.toContain('PLAINTEXT_ENC_KEY');
    expect(line).not.toContain(KEK_HEX);
  });

  it('throws NotFound when no ledger row exists', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue(null);
    const service = await makeService(client, ledger);
    const spy = vi.spyOn(service['logger'], 'log');

    await expect(service.fetchCredential('z1')).rejects.toThrow('No active RedisCloud ACL credential for zone z1');
    expect(spy).not.toHaveBeenCalled();
  });

  it('throws NotFound when the zone is torn down', async () => {
    const client = makeClient();
    const ledger = makeLedger();
    ledger.findByZoneId.mockResolvedValue({
      ...activeRow,
      state: 'torn_down',
      wrappedPassword: null,
      wrappedEncKey: null,
    });
    const service = await makeService(client, ledger);

    await expect(service.fetchCredential('z1')).rejects.toThrow('No active RedisCloud ACL credential for zone z1');
  });
});
