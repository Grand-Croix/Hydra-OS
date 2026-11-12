import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { composeEdition, STAND_IN_ID, StandInPolicyModule } from '../../../edition/__test__/policy-bindings.fixture';
import { PrismaClient } from '../../../prisma/prisma.client';
import { bootstrapInstanceOperator } from '../operator-bootstrap';

function recordingPrisma() {
  return { $transaction: vi.fn().mockRejectedValue(new Error('operator upsert reached')) };
}

describe('bootstrapInstanceOperator under contract bindings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips the operator upsert when the bound policy denies the designation', async () => {
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const prisma = recordingPrisma();
    const moduleRef = await composeEdition({
      provider: STAND_IN_ID,
      modules: [StandInPolicyModule],
      providers: [{ provide: PrismaClient, useValue: prisma }],
    });

    await bootstrapInstanceOperator(moduleRef);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(logs).toHaveBeenCalledWith(expect.stringContaining('skipping operator bootstrap'));
  });

  it('throws and skips the operator upsert when the bound policy did not attach', async () => {
    const prisma = recordingPrisma();
    const moduleRef = await composeEdition({
      provider: STAND_IN_ID,
      providers: [{ provide: PrismaClient, useValue: prisma }],
    });

    await expect(bootstrapInstanceOperator(moduleRef)).rejects.toThrow('"hydraos/operator-policy/v1"');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('runs the operator upsert when the operator policy falls back to its owner', async () => {
    const prisma = recordingPrisma();
    const moduleRef = await composeEdition({
      provider: null,
      providers: [{ provide: PrismaClient, useValue: prisma }],
    });

    await expect(bootstrapInstanceOperator(moduleRef)).rejects.toThrow('operator upsert reached');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });
});
