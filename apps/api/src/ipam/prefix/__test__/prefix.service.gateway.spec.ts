import type { UpdatePrefixDhcpConfig } from '@repo/api-client';
import { ContextService } from 'src/common/context/context.service';
import type { GatewayRepository } from 'src/ipam/gateway/gateway.repository';
import { LoggerService } from 'src/logger/logger.service';
import type { DhcpConfigPublisherService } from 'src/zctrl/dhcp/dhcp-config-publisher.service';
import type { DhcpConfigRedisWriterService } from 'src/zctrl/dhcp/dhcp-config-redis-writer.service';
import type { DhcpDerivationService } from 'src/zctrl/dhcp/dhcp-derivation.service';
import type { DhcpLeaseReaderService } from 'src/zctrl/dhcp/dhcp-lease-reader.service';
import { VrrpRedisWriterService } from 'src/zctrl/vrrp/vrrp-redis-writer.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrefixRepository } from '../prefix.repository';
import { PrefixService } from '../prefix.service';

const PREFIX_ID = 'prefix-1';
const NEW_GW = 'gw-ip-new';
const BAD_GW = 'gw-ip-bad';

describe('PrefixService gateway (Gateway-table backed)', () => {
  const repo = {
    restore: vi.fn(),
    validatePrefixGatewayRequest: vi.fn(),
    publishOrClearDhcpAtom: vi.fn(),
    requireLiveZone: vi.fn().mockResolvedValue(undefined),
    getAssociatedPrefixId: vi.fn().mockResolvedValue(null),
    updateDhcpConfigUnderZoneLock: vi.fn(),
    resolveGatewayIpId: vi.fn(),
    resolvePrefixGatewayIp: vi.fn(),
  };
  const gatewayRepo = {
    upsertForPrefix: vi.fn(),
    deletePrimaryForPrefix: vi.fn(),
  };
  const contextService = { requirePermission: vi.fn(), organizationId: 'org-1' };
  const dhcpPublisher = { republishOne: vi.fn().mockResolvedValue(true) };
  const service = new PrefixService(
    repo as unknown as PrefixRepository,
    gatewayRepo as unknown as GatewayRepository,
    contextService as unknown as ContextService,
    {} as VrrpRedisWriterService,
    {} as DhcpConfigRedisWriterService,
    dhcpPublisher as unknown as DhcpConfigPublisherService,
    {} as DhcpLeaseReaderService,
    {} as DhcpDerivationService,
    {} as never,
    { log: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as LoggerService,
    {} as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    repo.restore.mockResolvedValue({ id: PREFIX_ID });
    gatewayRepo.upsertForPrefix.mockResolvedValue({});
    gatewayRepo.deletePrimaryForPrefix.mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('setPrefixGateway validates first, then upserts the primary Gateway row', async () => {
    repo.validatePrefixGatewayRequest.mockResolvedValue({ valid: true });

    await service.setPrefixGateway(PREFIX_ID, NEW_GW);

    expect(repo.validatePrefixGatewayRequest).toHaveBeenCalledWith({ prefixId: PREFIX_ID, gatewayIpId: NEW_GW });
    expect(gatewayRepo.upsertForPrefix).toHaveBeenCalledWith(PREFIX_ID, NEW_GW, 'org-1');
    expect(gatewayRepo.deletePrimaryForPrefix).not.toHaveBeenCalled();
    expect(repo.restore).toHaveBeenCalledWith(PREFIX_ID);
  });

  it('setPrefixGateway rejects an invalid gateway before any Gateway write', async () => {
    repo.validatePrefixGatewayRequest.mockResolvedValue({ valid: false, reason: 'not inside prefix' });

    await expect(service.setPrefixGateway(PREFIX_ID, BAD_GW)).rejects.toMatchObject({ status: 400 });
    expect(gatewayRepo.upsertForPrefix).not.toHaveBeenCalled();
  });

  it('clearPrefixGateway deletes the primary Gateway row', async () => {
    await service.clearPrefixGateway(PREFIX_ID);

    expect(gatewayRepo.deletePrimaryForPrefix).toHaveBeenCalledWith(PREFIX_ID, 'org-1');
    expect(gatewayRepo.upsertForPrefix).not.toHaveBeenCalled();
  });

  describe('updateDhcpConfig gatewayIp', () => {
    const input: UpdatePrefixDhcpConfig = {
      dhcpMode: 'AUTHORITATIVE',
      dhcpLeaseTtlSeconds: 3600,
      ipxeBuildTarget: 'IPXE',
      dhcpOptions: [],
      dhcpProxyAllowedMacs: [],
      dhcpProxyPeerAuthoritative: false,
      dhcpRelayAgentIp: null,
    };

    beforeEach(() => {
      repo.restore.mockResolvedValue({
        id: PREFIX_ID,
        zoneId: 'zone-1',
        prefix: '10.0.1.0/24',
        role: 'COMMON',
        status: 'ACTIVE',
      });
      // The prefix-row write never sees the Gateway table, so it reports no gateway.
      repo.updateDhcpConfigUnderZoneLock.mockResolvedValue({ ...input, gatewayIp: null });
      repo.resolveGatewayIpId.mockResolvedValue(NEW_GW);
    });

    it('returns the gateway it just set, not the pre-write value', async () => {
      repo.resolvePrefixGatewayIp.mockResolvedValue('10.0.1.77');

      const result = await service.updateDhcpConfig(PREFIX_ID, { ...input, gatewayIp: '10.0.1.77' });

      expect(gatewayRepo.upsertForPrefix).toHaveBeenCalledWith(PREFIX_ID, NEW_GW, 'org-1');
      expect(result.gatewayIp).toBe('10.0.1.77');
    });

    it('returns the surviving secondary gateway after a null clear, as the read does', async () => {
      repo.resolvePrefixGatewayIp.mockResolvedValue('10.0.1.150');

      const result = await service.updateDhcpConfig(PREFIX_ID, { ...input, gatewayIp: null });

      expect(gatewayRepo.deletePrimaryForPrefix).toHaveBeenCalledWith(PREFIX_ID, 'org-1');
      expect(result.gatewayIp).toBe('10.0.1.150');
    });

    it('returns the unchanged gateway when gatewayIp is omitted', async () => {
      repo.resolvePrefixGatewayIp.mockResolvedValue('10.0.1.77');

      const result = await service.updateDhcpConfig(PREFIX_ID, input);

      expect(gatewayRepo.upsertForPrefix).not.toHaveBeenCalled();
      expect(gatewayRepo.deletePrimaryForPrefix).not.toHaveBeenCalled();
      expect(result.gatewayIp).toBe('10.0.1.77');
    });
  });
});
