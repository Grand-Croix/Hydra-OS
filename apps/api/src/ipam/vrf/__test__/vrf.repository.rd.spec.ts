// Proves the hub VRF repository applies the shared RFC 4364 route distinguisher rule, IPv4 form included.
import { BadRequestException } from '@nestjs/common';
import { ROUTE_DISTINGUISHER_MESSAGE } from '@repo/api-client';
import type { ContextService } from 'src/common/context/context.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it } from 'vitest';
import { VrfEntity } from '../vrf.entity';
import { VrfRepository } from '../vrf.repository';

const ORG_ID = '33333333-3333-3333-3333-333333333333';
const repository = new VrfRepository({} as PrismaClient, { organizationId: ORG_ID } as unknown as ContextService);

describe('VrfRepository.ensureValidRd', () => {
  it.each(['65000:1', '4200000000:7', '192.0.2.1:100'])('accepts %s', async (rd) => {
    await expect(repository.ensureValidRd(VrfEntity.create({ name: 'blue', rd }, ORG_ID))).resolves.toBeUndefined();
  });

  it.each(['zzz:1', '65536:4294967295', '192.0.2.1:65536', '256.0.0.1:1'])('refuses %s with a 400', async (rd) => {
    const result = repository.ensureValidRd(VrfEntity.create({ name: 'blue', rd }, ORG_ID));
    await expect(result).rejects.toBeInstanceOf(BadRequestException);
    await expect(result).rejects.toThrow(ROUTE_DISTINGUISHER_MESSAGE);
  });

  it('skips the check when an update leaves rd untouched', async () => {
    const entity = VrfEntity.restore({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'legacy',
      rd: 'not-a-real-rd',
      description: null,
      organizationId: ORG_ID,
      zoneId: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      deletedAt: null,
    });
    entity.applyUpdate({ description: 'renamed' });
    await expect(repository.ensureValidRd(entity)).resolves.toBeUndefined();
  });
});
