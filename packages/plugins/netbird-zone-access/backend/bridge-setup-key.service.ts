import { getPluginConfigToken } from '@hydrahost/plugin-sdk';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { getTelemetryMeter } from '@repo/telemetry';
import { getErrorMessage } from '@repo/utils';

import { type BridgeSetupKeyResponse, BridgeSetupKeyResponseSchema, type NetbirdZoneAccessConfig } from '../schemas';

import { BrokkrStateReader } from './brokkr-state.reader';
import { NetbirdApiClient } from './netbird-api.client';
import { LedgerRepository } from './netbird-ledger.repository';
import { bridgeSetupKeyName } from './netbird-names';
import { findSharedGroupId, ignoreMissing } from './netbird-utils';

const NETBIRD_CONFIG_TOKEN = getPluginConfigToken('netbird-zone-access');

export const BRIDGE_SETUP_KEY_EXPIRES_SECONDS = 86_400;

@Injectable()
export class BridgeSetupKeyService {
  private readonly logger = new Logger(BridgeSetupKeyService.name);

  private readonly keysMinted = getTelemetryMeter('brokkr-hub').createCounter(
    'brokkr.netbird.bridge_setup_keys_minted',
    { description: 'Persistent bridge enrollment setup keys minted' },
  );

  constructor(
    private readonly netbird: NetbirdApiClient,
    private readonly ledger: LedgerRepository,
    private readonly state: BrokkrStateReader,
    @Inject(NETBIRD_CONFIG_TOKEN) private readonly config: NetbirdZoneAccessConfig,
  ) {}

  async mintForOrg(zoneId: string, organizationId: string, bridgeName?: string): Promise<BridgeSetupKeyResponse> {
    await this.state.assertZoneOwnedBy(zoneId, organizationId);
    return this.mint(zoneId, bridgeName);
  }

  async mint(zoneId: string, bridgeName?: string): Promise<BridgeSetupKeyResponse> {
    const zone = await this.state.getZoneById(zoneId);
    if (!zone) throw new NotFoundException('Zone not found');

    const [zoneGroup, bridgeGroup] = await Promise.all([
      this.ledger.get(zoneId, 'zoneGroup'),
      this.ledger.get(zoneId, 'bridgeGroup'),
    ]);
    const zoneGroupId = zoneGroup?.externalId;
    const bridgeGroupId = bridgeGroup?.externalId;
    if (!zoneGroupId || !bridgeGroupId) {
      throw new BadRequestException('Zone NetBird groups are not provisioned yet — reconcile the zone first');
    }

    const sharedBridgesId = findSharedGroupId(await this.netbird.listGroups(), this.config.sharedGroupBridges);
    const previous = await this.ledger.get(zoneId, 'bridgeSetupKey');

    const setupKey = await this.netbird.createSetupKey({
      name: bridgeSetupKeyName(zone, bridgeName),
      expiresSeconds: BRIDGE_SETUP_KEY_EXPIRES_SECONDS,
      autoGroups: [zoneGroupId, bridgeGroupId, sharedBridgesId],
      ephemeral: false,
      allowExtraDnsLabels: true,
    });

    try {
      await this.ledger.upsert(zoneId, 'bridgeSetupKey', setupKey.id);
    } catch (error) {
      await this.deleteKeyQuietly(setupKey.id);
      throw error;
    }

    if (previous && previous.externalId !== setupKey.id) {
      await this.deleteKeyQuietly(previous.externalId);
    }

    this.keysMinted.add(1);
    return BridgeSetupKeyResponseSchema.parse({
      zoneId,
      setupKey: setupKey.key,
      managementUrl: this.config.apiBaseUrl,
      expiresAt: new Date(Date.now() + BRIDGE_SETUP_KEY_EXPIRES_SECONDS * 1000),
    });
  }

  private async deleteKeyQuietly(setupKeyId: string): Promise<void> {
    try {
      await ignoreMissing(this.netbird.deleteSetupKey(setupKeyId));
    } catch (error) {
      this.logger.warn(`Failed to delete NetBird setup key ${setupKeyId}: ${getErrorMessage(error)}`);
    }
  }
}
