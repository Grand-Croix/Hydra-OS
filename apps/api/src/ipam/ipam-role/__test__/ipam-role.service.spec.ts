import { ForbiddenException } from '@nestjs/common';
import { ContextService } from 'src/common/context/context.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpamChangelogWriter } from '../../changelog/changelog.writer';
import { IpamRoleRepository } from '../ipam-role.repository';
import { IpamRoleService } from '../ipam-role.service';

describe('IpamRoleService requirePermission gate', () => {
  const repo = { listPage: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() };
  const contextService = { requirePermission: vi.fn(), organizationId: 'org-1' };
  const role = { id: 'id', name: 'n', slug: 's', _count: { prefixes: 3, ipRanges: 1 } };
  const changelog = { record: vi.fn() };
  const service = new IpamRoleService(
    repo as unknown as IpamRoleRepository,
    contextService as unknown as ContextService,
    changelog as unknown as IpamChangelogWriter,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    contextService.requirePermission.mockImplementation(() => undefined);
    repo.create.mockResolvedValue(role);
    repo.findById.mockResolvedValue(role);
    repo.update.mockResolvedValue({ ...role, name: 'renamed' });
    repo.listPage.mockResolvedValue({ data: [role], meta: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 } });
  });
  afterEach(() => vi.restoreAllMocks());

  it('gates create and proceeds when allowed', async () => {
    await service.create({ name: 'n', slug: 's' });
    expect(contextService.requirePermission).toHaveBeenCalledWith('ipam', 'create');
    expect(repo.create).toHaveBeenCalledWith({ name: 'n', slug: 's' });
  });

  it('gates update and proceeds when allowed', async () => {
    await service.update('id', { name: 'n' });
    expect(contextService.requirePermission).toHaveBeenCalledWith('ipam', 'update');
    expect(repo.update).toHaveBeenCalledWith('id', { name: 'n' });
    expect(changelog.record).toHaveBeenCalledWith(
      'IpamPrefixVlanRole',
      'id',
      { id: 'id', name: 'n', slug: 's' },
      { id: 'id', name: 'renamed', slug: 's' },
    );
  });

  it('gates delete and proceeds when allowed', async () => {
    await service.delete('id');
    expect(contextService.requirePermission).toHaveBeenCalledWith('ipam', 'delete');
    expect(repo.delete).toHaveBeenCalledWith('id');
  });

  it('rejects writes and never touches the repo when requirePermission throws', async () => {
    contextService.requirePermission.mockImplementation(() => {
      throw new ForbiddenException();
    });

    await expect(service.create({ name: 'n', slug: 's' })).rejects.toThrow(ForbiddenException);
    await expect(service.update('id', { name: 'n' })).rejects.toThrow(ForbiddenException);
    await expect(service.delete('id')).rejects.toThrow(ForbiddenException);

    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.delete).not.toHaveBeenCalled();
  });

  it('returns the counts of prefixes and ranges in the caller organization', async () => {
    await expect(service.findById('id')).resolves.toEqual({
      id: 'id',
      name: 'n',
      slug: 's',
      prefixCount: 3,
      ipRangeCount: 1,
    });
    expect(repo.findById).toHaveBeenCalledWith('id', 'org-1');
  });

  it('gates reads behind ipam:read', async () => {
    await service.list({ page: 1, search: 'q' });
    await service.findById('id');
    expect(contextService.requirePermission).toHaveBeenCalledWith('ipam', 'read');
    expect(contextService.requirePermission).toHaveBeenCalledTimes(2);
  });
});
