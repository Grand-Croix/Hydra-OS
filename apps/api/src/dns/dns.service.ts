import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateDnsDomain,
  CreateDnsRecord,
  DnsRecordListQuery,
  UpdateDnsDomain,
  UpdateDnsRecord,
} from '@repo/api-client';
import { DnsZoneWrites } from '@repo/device-domain';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { requireZoneOwnership } from 'src/common/zone-ownership';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { DnsRecordsPublisherService } from 'src/zctrl/dns/dns-records-publisher.service';

@Injectable()
export class DnsService {
  private readonly writes: DnsZoneWrites;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
    private readonly publisher: DnsRecordsPublisherService,
    @Logger(DnsService.name) private readonly logger: LoggerService,
  ) {
    this.writes = new DnsZoneWrites(prisma, {
      notFound: (message) => new NotFoundException(message),
      conflict: (message) => new ConflictException(message),
      badRequest: (message) => new BadRequestException(message),
    });
  }

  async listDomains(zoneId: string) {
    this.contextService.requirePermission('zone', 'read');
    await this.requireZone(zoneId);
    return this.writes.listDomains(zoneId);
  }

  async getDomain(zoneId: string, domainId: string) {
    this.contextService.requirePermission('zone', 'read');
    await this.requireZone(zoneId);
    return this.writes.getDomain(zoneId, domainId);
  }

  async createDomain(zoneId: string, dto: CreateDnsDomain) {
    this.contextService.requirePermission('zone', 'update');
    await this.requireZone(zoneId);
    const domain = await this.writes.createDomain(zoneId, dto);
    await this.publisher.republishForZone(zoneId);
    return domain;
  }

  async updateDomain(zoneId: string, domainId: string, dto: UpdateDnsDomain) {
    this.contextService.requirePermission('zone', 'update');
    await this.requireZone(zoneId);
    const updated = await this.writes.updateDomain(zoneId, domainId, dto);
    await this.publisher.republishForZone(zoneId);
    return updated;
  }

  async deleteDomain(zoneId: string, domainId: string) {
    this.contextService.requirePermission('zone', 'update');
    await this.requireZone(zoneId);
    const domain = await this.writes.deleteDomain(zoneId, domainId);
    // Audit BEFORE the publish: a republish failure must never lose the record of a completed delete.
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `DNS domain "${domain.name}" (${domain.id}) deleted from zone ${zoneId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    await this.publisher.republishForZone(zoneId);
  }

  async listRecords(zoneId: string, domainId: string, query: DnsRecordListQuery) {
    this.contextService.requirePermission('zone', 'read');
    await this.requireZone(zoneId);
    return this.writes.listRecords(zoneId, domainId, query);
  }

  async createRecord(zoneId: string, domainId: string, dto: CreateDnsRecord) {
    this.contextService.requirePermission('zone', 'update');
    await this.requireZone(zoneId);
    const record = await this.writes.createRecord(zoneId, domainId, dto);
    await this.publisher.republishForZone(zoneId);
    return record;
  }

  async updateRecord(zoneId: string, domainId: string, recordId: string, dto: UpdateDnsRecord) {
    this.contextService.requirePermission('zone', 'update');
    await this.requireZone(zoneId);
    const updated = await this.writes.updateRecord(zoneId, domainId, recordId, dto);
    await this.publisher.republishForZone(zoneId);
    return updated;
  }

  async deleteRecord(zoneId: string, domainId: string, recordId: string) {
    this.contextService.requirePermission('zone', 'update');
    await this.requireZone(zoneId);
    const record = await this.writes.deleteRecord(zoneId, domainId, recordId);
    // Audit BEFORE the publish: a republish failure must never lose the record of a completed delete.
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `DNS record "${record.name}" (${record.id}) deleted from domain ${domainId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    await this.publisher.republishForZone(zoneId);
  }

  private async requireZone(zoneId: string) {
    return requireZoneOwnership(this.prisma, zoneId, this.contextService.organizationId);
  }
}
