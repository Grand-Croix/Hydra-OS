import type {
  PluginDhcpRepublishResult,
  PluginDhcpRequests,
  PluginListPrefixDhcpReservationsRequest,
  PluginRepublishPrefixDhcpRequest,
  PluginRepublishZoneDhcpOpsRequest,
} from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';
import { DhcpConfigPublisherService } from './dhcp-config-publisher.service';
import { DhcpDerivationService } from './dhcp-derivation.service';

// No authz here by design: plugins gate their own callers (operator-only) — the
// trust boundary is documented on the `PLUGIN_DHCP_REQUESTS` SDK token.
@Injectable()
export class HostPluginDhcpRequests implements PluginDhcpRequests {
  constructor(
    private readonly publisher: DhcpConfigPublisherService,
    private readonly derivation: DhcpDerivationService,
  ) {}

  async listPrefixReservations(input: PluginListPrefixDhcpReservationsRequest): Promise<unknown[]> {
    return this.derivation.listReservationsForPrefix(input.prefixId);
  }

  async republishPrefix(input: PluginRepublishPrefixDhcpRequest): Promise<PluginDhcpRepublishResult> {
    return { published: await this.publisher.republishOne(input.prefixId) };
  }

  async republishZoneOps(input: PluginRepublishZoneDhcpOpsRequest): Promise<PluginDhcpRepublishResult> {
    return { published: await this.publisher.publishZoneOps(input.zoneId) };
  }
}
