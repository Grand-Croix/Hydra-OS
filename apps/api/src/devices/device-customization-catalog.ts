import { ConflictException, HttpException } from '@nestjs/common';
import { ServerSpecHelper, type ServerSpecsInput } from '@repo/device-domain';
import {
  buildCustomizationCatalog,
  emptyCustomizationCatalog,
  resolveZoneBuildId,
  type CustomizationCatalog,
} from '@repo/layers';
import { getErrorMessage } from 'src/common/error-utils';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';

export async function loadCustomizationCatalog(
  prisma: PrismaClient,
  device: ServerSpecsInput & { zoneId: string | null },
  logger: LoggerService,
  subject: string,
): Promise<CustomizationCatalog> {
  const hw = ServerSpecHelper.hardwareSummary(device);
  try {
    const buildId = await resolveZoneBuildId(prisma, device.zoneId, { Exception: ConflictException });
    return await buildCustomizationCatalog(hw.gpuModel, ServerSpecHelper.teeCapable(device), hw.architecture, {
      onComponentError: (error) =>
        logger.error(`Failed to hydrate customization components for ${subject}: ${getErrorMessage(error)}`),
      buildId: buildId ?? undefined,
    });
  } catch (error) {
    if (error instanceof HttpException) throw error;
    logger.error(`Failed to hydrate customization catalog for ${subject}: ${getErrorMessage(error)}`);
    return emptyCustomizationCatalog();
  }
}
