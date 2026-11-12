// Proves updateDhcpConfig maps the DHCP constraint violations Postgres raises through the PrismaPg adapter to 4xx.
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { UpdatePrefixDhcpConfig } from '@repo/api-client';
import { Prisma } from '@repo/database';
import type { ContextService } from 'src/common/context/context.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrefixRepository } from '../prefix.repository';

const INPUT: UpdatePrefixDhcpConfig = {
  dhcpMode: 'AUTHORITATIVE',
  dhcpLeaseTtlSeconds: null,
  ipxeBuildTarget: 'IPXE',
  dhcpOptions: [],
  dhcpProxyAllowedMacs: [],
  dhcpProxyPeerAuthoritative: false,
  dhcpRelayAgentIp: '10.9.0.1',
};

const adapterError = (originalCode: string, originalMessage: string, kind = 'postgres') =>
  new Prisma.PrismaClientKnownRequestError('raw query failed', {
    code: 'P2010',
    clientVersion: 'test',
    meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode, originalMessage, kind } } },
  });

describe('PrefixRepository.updateDhcpConfig constraint mapping', () => {
  let queryRaw: ReturnType<typeof vi.fn>;
  let repo: PrefixRepository;

  beforeEach(() => {
    queryRaw = vi.fn();
    const prisma = {
      $queryRaw: queryRaw,
      $executeRaw: vi.fn(),
      $transaction: vi.fn(async (handler: (tx: unknown) => Promise<unknown>) =>
        handler({ $queryRaw: queryRaw, $executeRaw: vi.fn(), changelog: { create: vi.fn() } }),
      ),
      changelog: { create: vi.fn() },
    } as unknown as PrismaClient;
    const contextService = {
      organizationId: 'org-1',
      identity: { organizationId: 'org-1' },
      resolveActor: () => ({ actorId: 'user-1', actorType: 'user' }),
    } as unknown as ContextService;
    repo = new PrefixRepository(prisma, contextService);
  });

  it('409s when another DHCP-enabled prefix in the zone holds the relay agent IP', async () => {
    queryRaw.mockRejectedValueOnce(
      adapterError(
        '23505',
        'duplicate key value violates unique constraint "Prefix_zone_dhcpRelayAgentIp_enabled_key"',
        'UniqueConstraintViolation',
      ),
    );

    const error = await repo.updateDhcpConfig('prefix-1', INPUT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect(error).toHaveProperty('message', expect.stringContaining('10.9.0.1'));
  });

  it.each([
    ['Prefix_active_relay_requires_agent_ip_check', 'requires a DHCP relay agent IP'],
    ['Prefix_relay_requires_zone_check', 'belongs to a zone'],
    ['Prefix_dhcpRelayAgentIp_unicast_check', 'routable unicast IPv4 address'],
    ['Prefix_dhcp_requires_zone_check', 'became DHCP-ineligible'],
  ])('400s when the %s CHECK trips', async (constraint, expected) => {
    queryRaw.mockRejectedValueOnce(adapterError('23514', `violates check constraint "${constraint}"`));

    const error = await repo.updateDhcpConfig('prefix-1', INPUT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error).toHaveProperty('message', expect.stringContaining(expected));
  });

  it('rethrows a violation of an unrelated unique index', async () => {
    const unrelated = adapterError('23505', 'duplicate key value violates unique constraint "Prefix_other_key"');
    queryRaw.mockRejectedValueOnce(unrelated);

    await expect(repo.updateDhcpConfig('prefix-1', INPUT)).rejects.toBe(unrelated);
  });
});
