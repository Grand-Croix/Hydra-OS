import { BadRequestException } from '@nestjs/common';
import { createPrismaClientOptions } from '@repo/database';
import { randomBytes, randomUUID } from 'crypto';
import { AuthType, type IdentityContext } from 'src/auth/identity-context';
import { DesignationOperatorPolicy } from 'src/common/authz/operator-policy';
import { ContextService } from 'src/common/context/context.service';
import { EventLogRepository } from 'src/event-log/event-log.repository';
import { EventLogService } from 'src/event-log/event-log.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SshKeysService } from '../sshkeys.service';

// Proves the per-user advisory lock serializes concurrent creates; on an unlocked
// check-then-insert both callers pass the duplicate check and two rows land.

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('ssh key create concurrency (integration, live DB)', () => {
  let prisma: PrismaClient;
  let contextService: ContextService;
  let service: SshKeysService;
  let organizationId: string;
  let userId: string;

  const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn(), verbose: vi.fn() };

  const sshString = (bytes: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const freshKey = () =>
    `ssh-ed25519 ${Buffer.concat([sshString(Buffer.from('ssh-ed25519')), sshString(randomBytes(32))]).toString('base64')}`;

  function identity(): IdentityContext {
    return {
      authType: AuthType.Session,
      role: 'Owner',
      organizationId,
      organization: { id: organizationId },
      permissions: new Set(['ssh-key:create']),
      session: { user: { id: userId, email: 'int@example.com' } },
    } as unknown as IdentityContext;
  }

  const runInContext = <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      contextService.run(
        {
          requestId: `req-${randomUUID()}`,
          identity: identity(),
          method: 'POST',
          path: '/api/v1/ssh-keys',
          ipAddress: '203.0.113.9',
          userAgent: 'vitest',
        },
        () => {
          fn().then(resolve, reject);
        },
      );
    });

  beforeAll(async () => {
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString! }));
    contextService = new ContextService(new DesignationOperatorPolicy());
    service = new SshKeysService(
      prisma,
      contextService,
      new EventLogService(new EventLogRepository(prisma), logger as never, contextService),
    );

    const org = await prisma.organization.create({
      data: { name: `it-race-ssh-${randomUUID()}`, tenantType: 'DemandCustomer' },
    });
    organizationId = org.id;

    const user = await prisma.user.create({
      data: { email: `it-race-ssh-${randomUUID()}@example.com`, firstName: 'Int', lastName: 'Test' },
    });
    userId = user.id;
  }, 60_000);

  afterAll(async () => {
    await prisma.eventLog.deleteMany({ where: { organizationId } });
    await prisma.sshKeys.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.$disconnect();
  });

  it('stores one row and rejects the loser when two creates race on the same fingerprint', async () => {
    const key = freshKey();
    const fingerprint = await service.getFingerprint(key);

    const settled = await Promise.allSettled([
      runInContext(() => service.createSshKey({ name: 'race-a', key })),
      runInContext(() => service.createSshKey({ name: 'race-b', key })),
    ]);

    const created = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    const rejected = settled.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));

    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toBeInstanceOf(BadRequestException);
    expect(rejected[0]).toMatchObject({ message: 'SSH key already exists' });

    const rows = await prisma.sshKeys.findMany({ where: { userId, fingerprint, dateDeleted: null } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(created[0].id);
  });

  it('lets concurrent creates of distinct keys through', async () => {
    const settled = await Promise.allSettled([
      runInContext(() => service.createSshKey({ name: 'distinct-a', key: freshKey() })),
      runInContext(() => service.createSshKey({ name: 'distinct-b', key: freshKey() })),
    ]);

    expect(settled.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
  });
});
