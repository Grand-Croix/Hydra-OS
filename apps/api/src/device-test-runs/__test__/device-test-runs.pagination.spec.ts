// Proves the test runs list turns filter pills into Prisma conditions and drops unknown enum values.
import { paginateQuery } from '@repo/database/pagination';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceTestRunsPaginationConfig } from '../device-test-runs.pagination';

describe('deviceTestRunsPaginationConfig', () => {
  const findMany = vi.fn();
  const count = vi.fn();
  const delegate = { findMany, count };

  beforeEach(() => {
    vi.resetAllMocks();
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);
  });

  it('applies type, status and result filter pills', async () => {
    await paginateQuery(
      delegate,
      { filters: 'type:eq:GpuBurnIn|status:eq:Completed|testPassed:eq:Yes' },
      deviceTestRunsPaginationConfig,
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([{ type: 'GpuBurnIn' }, { status: 'Completed' }, { testPassed: true }]),
        }),
      }),
    );
  });

  it('drops a type pill outside the enum', async () => {
    await paginateQuery(delegate, { filters: 'type:eq:Unknown' }, deviceTestRunsPaginationConfig);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
  });
});
