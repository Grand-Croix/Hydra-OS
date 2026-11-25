import { Logger } from '@nestjs/common';
import { Prisma } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NetrisVpcService } from '../netris-vpc.service';

// Shape the pg driver adapter gives a raw query's unique violation: P2010 with no meta.code and no error.cause.
function rawUniqueViolation(constraint: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Raw query failed. Code: `23505`.', {
    code: 'P2010',
    clientVersion: 'test',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '23505',
          originalMessage: `duplicate key value violates unique constraint "${constraint}"`,
          kind: 'UniqueConstraintViolation',
          constraint: { fields: ['cluster_id'] },
        },
      },
    },
  });
}

const winnerRow = {
  netrisTenantId: 1,
  netrisVpcId: 2,
  netrisVnetId: 3,
  vrfId: 'vrf-1',
  allocationPrefixId: 'prefix-alloc-1',
  subnetPrefixId: 'prefix-1',
  gatewayId: 'gateway-1',
  gatewayIpId: 'gwip-1',
};

function serviceRacing(createError: Error) {
  const db = {
    $queryRawUnsafe: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([winnerRow]),
  };
  const service = Reflect.construct(NetrisVpcService, [db, {}, {}]);
  Reflect.set(service, 'create', vi.fn().mockRejectedValueOnce(createError));
  return service;
}

describe('NetrisVpcService.ensureVpc concurrent create', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reloads the winner row when the pg driver adapter reports the vpc cluster unique violation', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const service = serviceRacing(rawUniqueViolation('vpc_cluster_id_key'));

    await expect(service.ensureVpc('cluster-1', 'org-1', 'zone-1')).resolves.toEqual(winnerRow);
    expect(warn).toHaveBeenCalledWith(
      'Detected concurrent VPC create for cluster cluster-1; reloading existing VPC row',
    );
  });

  it('rethrows a unique violation on another constraint', async () => {
    const error = rawUniqueViolation('Prefix_prefix_key');
    const service = serviceRacing(error);

    await expect(service.ensureVpc('cluster-1', 'org-1', 'zone-1')).rejects.toBe(error);
  });
});
