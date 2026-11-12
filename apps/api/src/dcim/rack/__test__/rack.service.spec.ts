import { NotFoundException } from '@nestjs/common';
import type { TagAssignmentRepository } from '@repo/tags';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RackRoleRecord } from '../../rack-role/rack-role.record';
import { RackRecord } from '../rack.record';
import { RackService } from '../rack.service';

const build = () => new RackService({} as TagAssignmentRepository);

describe('RackService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects a create with an unknown rack role before writing the rack', async () => {
    vi.spyOn(RackRoleRecord, 'findByIdOrThrow').mockRejectedValue(new NotFoundException('Rack role not found'));
    const create = vi.spyOn(RackRecord, 'create');

    await expect(build().create({ name: 'PHX1-A2', zoneId: 'zone-1', roleId: 'missing' })).rejects.toThrow(
      NotFoundException,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects an update with an unknown rack role before writing the rack', async () => {
    vi.spyOn(RackRoleRecord, 'findByIdOrThrow').mockRejectedValue(new NotFoundException('Rack role not found'));
    const updateById = vi.spyOn(RackRecord, 'updateById');

    await expect(build().update('rack-1', { roleId: 'missing' })).rejects.toThrow(NotFoundException);
    expect(updateById).not.toHaveBeenCalled();
  });
});
