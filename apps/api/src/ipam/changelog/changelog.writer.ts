import { Injectable } from '@nestjs/common';
import { changelogCreateData } from '@repo/device-domain';
import type { ChangelogSnapshot, IpamChangelogTable } from '@repo/utils';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';

/** Changelog writes for the IPAM resources that are not on `BaseIpamRepository`. */
@Injectable()
export class IpamChangelogWriter {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
    @Logger(IpamChangelogWriter.name) private readonly logger: LoggerService,
  ) {}

  /** Callers record after the mutation has committed, so a failed write must not turn it into an error response. */
  async record(
    tableName: IpamChangelogTable,
    pk: string,
    before: ChangelogSnapshot | null,
    after: ChangelogSnapshot | null,
  ): Promise<void> {
    try {
      const { actorId, actorType } = this.contextService.resolveActor();
      await this.prisma.changelog.create({
        data: changelogCreateData(tableName, pk, before, after, {
          organizationId: this.contextService.identity?.organizationId ?? null,
          actorId,
          actorType,
        }),
      });
    } catch (error) {
      this.logger.error(`Changelog write failed for ${tableName} ${pk}: ${getErrorMessage(error)}`);
    }
  }
}
