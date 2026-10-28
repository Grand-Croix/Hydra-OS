import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LedgerRow, NetbirdZoneAccessConfig } from '../../schemas';
import { BRIDGE_SETUP_KEY_EXPIRES_SECONDS, BridgeSetupKeyService } from '../bridge-setup-key.service';

const ZONE = '33333333-3333-4333-8333-333333333333';
const ORG = '99999999-9999-4999-8999-999999999999';
const PLAINTEXT_KEY = 'nb-plaintext-bridge-setup-key';

const config: NetbirdZoneAccessConfig = {
  apiBaseUrl: 'https://api.netbird.io',
  apiToken: 'token',
  sharedGroupBridges: 'Brokkr Bridges',
  sharedGroupSupport: 'Support Agents',
  sharedGroupHosts: 'Marketplace Hosts',
  sharedGroupHydraAdmins: 'Hydra-Admins',
};

function ledgerRow(kind: LedgerRow['kind'], externalId: string): LedgerRow {
  return {
    id: '00000000-0000-4000-8000-000000000000',
    zoneId: ZONE,
    kind,
    externalId,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

describe('BridgeSetupKeyService', () => {
  const netbird = {
    listGroups: vi.fn(),
    createSetupKey: vi.fn(),
    deleteSetupKey: vi.fn(),
  };
  const ledger = {
    get: vi.fn(),
    upsert: vi.fn(),
  };
  const state = {
    assertZoneOwnedBy: vi.fn(),
    getZoneById: vi.fn(),
  };

  function stubLedger(rows: Partial<Record<LedgerRow['kind'], string>>) {
    ledger.get.mockImplementation(async (_zoneId: string, kind: LedgerRow['kind']) =>
      rows[kind] ? ledgerRow(kind, rows[kind]!) : null,
    );
  }

  let service: BridgeSetupKeyService;

  beforeEach(() => {
    vi.resetAllMocks();
    state.assertZoneOwnedBy.mockResolvedValue(undefined);
    state.getZoneById.mockResolvedValue({ id: ZONE, name: 'zone-a', uuidSuffix: 'a1b2c3', networkType: 'FLAT', deletedAt: null });
    netbird.listGroups.mockResolvedValue([
      { id: 'grp-shared-bridges', name: 'Brokkr Bridges' },
      { id: 'grp-shared-hosts', name: 'Marketplace Hosts' },
    ]);
    netbird.createSetupKey.mockResolvedValue({ id: 'sk-bridge', key: PLAINTEXT_KEY });
    ledger.upsert.mockResolvedValue(ledgerRow('bridgeSetupKey', 'sk-bridge'));
    service = new BridgeSetupKeyService(netbird as never, ledger as never, state as never, config);
  });

  describe('mint', () => {
    it('mints a persistent single-use key targeting the zone, bridge, and shared bridges groups', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });

      const before = Date.now();
      const result = await service.mint(ZONE);

      expect(netbird.createSetupKey).toHaveBeenCalledWith({
        name: 'Brokkr Bridge (a1b2c3) - zone-a',
        expiresSeconds: BRIDGE_SETUP_KEY_EXPIRES_SECONDS,
        autoGroups: ['grp-zone', 'grp-bridge', 'grp-shared-bridges'],
        ephemeral: false,
        allowExtraDnsLabels: true,
      });
      expect(result.setupKey).toBe(PLAINTEXT_KEY);
      expect(result.zoneId).toBe(ZONE);
      expect(result.managementUrl).toBe('https://api.netbird.io');
      expect(result.expiresAt.getTime()).toBeGreaterThanOrEqual(before + BRIDGE_SETUP_KEY_EXPIRES_SECONDS * 1000);
    });

    it('ledgers the NetBird key ID under bridgeSetupKey and never the plaintext key', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });

      await service.mint(ZONE);

      expect(ledger.upsert).toHaveBeenCalledWith(ZONE, 'bridgeSetupKey', 'sk-bridge');
      expect(JSON.stringify(ledger.upsert.mock.calls)).not.toContain(PLAINTEXT_KEY);
    });

    it('appends the bridge name to the key name for auditing', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });

      await service.mint(ZONE, 'edge-01');

      expect(netbird.createSetupKey).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Brokkr Bridge (a1b2c3) - zone-a - edge-01' }),
      );
    });

    it('rejects with 404 when the zone is not active', async () => {
      state.getZoneById.mockResolvedValue(null);

      await expect(service.mint(ZONE)).rejects.toThrow(NotFoundException);
      expect(netbird.createSetupKey).not.toHaveBeenCalled();
    });

    it('rejects with 400 when the zone groups are not reconciled yet', async () => {
      stubLedger({ zoneGroup: 'grp-zone' });

      await expect(service.mint(ZONE)).rejects.toThrow(BadRequestException);
      expect(netbird.createSetupKey).not.toHaveBeenCalled();
      expect(ledger.upsert).not.toHaveBeenCalled();
    });

    it('rejects when the shared bridges group does not exist in NetBird', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });
      netbird.listGroups.mockResolvedValue([{ id: 'grp-shared-hosts', name: 'Marketplace Hosts' }]);

      await expect(service.mint(ZONE)).rejects.toThrow("Shared NetBird group 'Brokkr Bridges' not found");
      expect(netbird.createSetupKey).not.toHaveBeenCalled();
    });

    it('deletes the freshly minted key when the ledger persist fails', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });
      const persistError = new Error('unique constraint');
      ledger.upsert.mockRejectedValue(persistError);

      await expect(service.mint(ZONE)).rejects.toBe(persistError);
      expect(netbird.deleteSetupKey).toHaveBeenCalledWith('sk-bridge');
    });

    it('revokes the previously ledgered key after the replacement is ledgered', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge', bridgeSetupKey: 'sk-old' });

      const result = await service.mint(ZONE);

      expect(ledger.upsert).toHaveBeenCalledWith(ZONE, 'bridgeSetupKey', 'sk-bridge');
      expect(netbird.deleteSetupKey).toHaveBeenCalledWith('sk-old');
      expect(result.setupKey).toBe(PLAINTEXT_KEY);
    });

    it('still returns the new key when revoking the previous key fails', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge', bridgeSetupKey: 'sk-old' });
      netbird.deleteSetupKey.mockRejectedValue(new Error('transient outage'));

      const result = await service.mint(ZONE);

      expect(result.setupKey).toBe(PLAINTEXT_KEY);
    });

    it('treats an already-deleted previous key as revoked', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge', bridgeSetupKey: 'sk-old' });
      netbird.deleteSetupKey.mockRejectedValue(new NotFoundException('NetBird resource not found'));

      const result = await service.mint(ZONE);

      expect(result.setupKey).toBe(PLAINTEXT_KEY);
    });
  });

  describe('mintForOrg', () => {
    it('rejects before touching NetBird when the zone belongs to another organization', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });
      state.assertZoneOwnedBy.mockRejectedValue(new NotFoundException('Zone not found'));

      await expect(service.mintForOrg(ZONE, ORG)).rejects.toThrow(NotFoundException);
      expect(ledger.get).not.toHaveBeenCalled();
      expect(netbird.createSetupKey).not.toHaveBeenCalled();
    });

    it('asserts ownership then mints', async () => {
      stubLedger({ zoneGroup: 'grp-zone', bridgeGroup: 'grp-bridge' });

      const result = await service.mintForOrg(ZONE, ORG, 'edge-01');

      expect(state.assertZoneOwnedBy).toHaveBeenCalledWith(ZONE, ORG);
      expect(result.setupKey).toBe(PLAINTEXT_KEY);
    });
  });
});
