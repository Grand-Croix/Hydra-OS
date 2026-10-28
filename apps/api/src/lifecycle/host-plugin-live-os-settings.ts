import type { PluginLiveOsSettings, PluginPlatformLiveOs, PluginSetPlatformLiveOsRequest } from '@hydrahost/plugin-sdk';
import { BadRequestException, Injectable } from '@nestjs/common';
import { isLiveOsSlug } from '@repo/utils';
import { LiveOsRepublisher } from 'src/brokkr-bridge/device-record/live-os-republisher.service';
import { LiveOsReader, PLATFORM_SETTINGS_ID, requireLiveLayerId } from 'src/brokkr-bridge/device-record/live-os.reader';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';

// No authz here by design: plugins gate their own callers (operator-only) — the
// trust boundary is documented on the `PLUGIN_LIVE_OS_SETTINGS` SDK token.
@Injectable()
export class HostPluginLiveOsSettings implements PluginLiveOsSettings {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly liveOsReader: LiveOsReader,
    private readonly republisher: LiveOsRepublisher,
    @Logger(HostPluginLiveOsSettings.name) private readonly logger: LoggerService,
  ) {}

  async getPlatformLiveOs(): Promise<PluginPlatformLiveOs> {
    const slug = await this.liveOsReader.platformSlug();
    return {
      defaultLiveOs: isLiveOsSlug(slug) ? slug : null,
      effective: await this.liveOsReader.platformDefault(),
      options: await this.liveOsReader.options(),
    };
  }

  async setPlatformLiveOs(input: PluginSetPlatformLiveOsRequest): Promise<PluginPlatformLiveOs> {
    const { liveOs } = input;
    let defaultLiveLayerId: string | null = null;
    if (liveOs !== null) {
      if (!isLiveOsSlug(liveOs)) {
        throw new BadRequestException(`'${liveOs}' is not a live OS layer`);
      }
      defaultLiveLayerId = await requireLiveLayerId(this.prisma, liveOs);
    }

    await this.prisma.platformSettings.upsert({
      where: { id: PLATFORM_SETTINGS_ID },
      create: { id: PLATFORM_SETTINGS_ID, defaultLiveLayerId },
      update: { defaultLiveLayerId },
    });
    this.logger.log(`Platform live OS set to ${liveOs ?? 'the built-in default'} | actor=${input.triggeredByEmail}`);
    await this.republisher.enqueue({ level: 'platform' });
    return this.getPlatformLiveOs();
  }
}
