import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ZoneDnsConfig } from '@repo/api-client';
import { DnsZoneWrites } from '@repo/device-domain';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { DnsConfigPublisherService } from 'src/zctrl/dns/dns-config-publisher.service';

@Injectable()
export class DnsConfigService {
  private readonly writes: DnsZoneWrites;

  constructor(
    prisma: PrismaClient,
    private readonly contextService: ContextService,
    private readonly dnsPublisher: DnsConfigPublisherService,
    @Logger(DnsConfigService.name) private readonly logger: LoggerService,
  ) {
    this.writes = new DnsZoneWrites(prisma, {
      notFound: (message) => new NotFoundException(message),
      conflict: (message) => new ConflictException(message),
      badRequest: (message) => new BadRequestException(message),
    });
  }

  async getZoneDnsConfig(zoneId: string): Promise<ZoneDnsConfig> {
    this.contextService.requirePermission('zone', 'read');
    return this.writes.getConfig(zoneId, this.contextService.organizationId);
  }

  async updateZoneDnsConfig(zoneId: string, body: ZoneDnsConfig): Promise<ZoneDnsConfig> {
    this.contextService.requirePermission('zone', 'update');
    const config = await this.writes.updateConfig(zoneId, body, this.contextService.organizationId);

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(`DNS config updated for zone ${zoneId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`);

    await this.dnsPublisher.publishZoneDnsConfig(zoneId);
    return config;
  }
}
