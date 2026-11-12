// The members page shows pending invitations only; its results count comes from this list's count, so the status filter must reach the count query too.
import type { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationInvitationsRepository } from '../organization-invitations.repository';

function repositoryWithSpies() {
  const invitation = { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) };
  const repository = new OrganizationInvitationsRepository({ invitation } as unknown as PrismaClient);
  return { repository, invitation };
}

describe('OrganizationInvitationsRepository.findByOrganizationIdPaginated', () => {
  it('excludes non-pending invitations from both the rows and the total when filtered by status', async () => {
    const { repository, invitation } = repositoryWithSpies();

    await repository.findByOrganizationIdPaginated('org-1', { filters: 'status:eq:pending' });

    const pendingInOrg = { organizationId: 'org-1', AND: [{ status: 'pending' }] };
    expect(invitation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: pendingInOrg }));
    expect(invitation.count).toHaveBeenCalledWith({ where: pendingInOrg });
  });
});
