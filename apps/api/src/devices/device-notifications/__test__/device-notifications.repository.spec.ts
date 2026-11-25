import { Test } from '@nestjs/testing';
import { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import { DeviceNotificationsRepository } from '../device-notifications.repository';

const supplierMembers = [
  { id: 'mem-human', deletedAt: null, user: { id: 'u-human', kind: 'Human', email: 'ops@example.com' } },
  {
    id: 'mem-service',
    deletedAt: null,
    user: { id: 'u-service', kind: 'Service', email: 'service+u-service@service-users.invalid' },
  },
];

type MembersQuery = { include: { supplier: { include: { members: { where: { user?: { kind: string } } } } } } };

async function repositoryOver(findUnique: unknown) {
  const moduleRef = await Test.createTestingModule({
    providers: [DeviceNotificationsRepository, { provide: PrismaClient, useValue: { device: { findUnique } } }],
  }).compile();
  return moduleRef.get(DeviceNotificationsRepository);
}

describe('DeviceNotificationsRepository supplier recipients', () => {
  it('filters supplier members to people holding device:update', async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const repo = await repositoryOver(findUnique);

    await expect(repo.getDeviceWithSupplierAndDeployment('dev-1')).resolves.toBeNull();

    expect(findUnique.mock.calls[0][0].include.supplier.include.members.where).toEqual({
      deletedAt: null,
      user: { kind: 'Human' },
      assignedRole: {
        rolePermissions: { some: { permission: { resource: 'device', action: 'update' } } },
      },
    });
  });

  it('never returns a service user as a failure email recipient', async () => {
    const findUnique = vi.fn((args: MembersQuery) => {
      const kind = args.include.supplier.include.members.where.user?.kind;
      return Promise.resolve({
        id: 'dev-1',
        interfaces: [],
        server: null,
        supplier: { id: 'sup-1', members: supplierMembers.filter((m) => kind === undefined || m.user.kind === kind) },
      });
    });
    const repo = await repositoryOver(findUnique);

    const result = await repo.getDeviceWithSupplierAndDeployment('dev-1');

    expect(result?.device.supplier?.members.map((m) => m.user.email)).toEqual(['ops@example.com']);
  });
});
