import type { PluginDnsRepublishResult, PluginDnsRequests, PluginRepublishZoneDnsRequest } from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';
import { DnsConfigPublisherService } from './dns-config-publisher.service';
import { DnsRecordsPublisherService } from './dns-records-publisher.service';

// No authz here by design: plugins gate their own callers (operator-only) — the
// trust boundary is documented on the `PLUGIN_DNS_REQUESTS` SDK token.
@Injectable()
export class HostPluginDnsRequests implements PluginDnsRequests {
  constructor(
    private readonly configPublisher: DnsConfigPublisherService,
    private readonly recordsPublisher: DnsRecordsPublisherService,
  ) {}

  async republishZone({ zoneId }: PluginRepublishZoneDnsRequest): Promise<PluginDnsRepublishResult> {
    const [config, records] = await Promise.all([
      this.configPublisher.publishZoneDnsConfig(zoneId),
      this.recordsPublisher.republishForZone(zoneId),
    ]);
    return { published: config && records };
  }
}
