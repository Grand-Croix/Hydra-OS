import { Controller, Get, HttpStatus, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { extractJobIdFromRequest } from '../common/middleware/job-id.middleware.js';
import { logError, logInfo } from '../logger/logger.service.js';

import { apiDoc } from '../docs/api-doc.js';
import { zoneControllerStatusResponseSchema } from './zctrl-status.schema.js';
import { ZctrlStatusServiceError, createZctrlStatusService } from './zctrl-status.service.js';

const APP_CLASS_NAME = 'routes-status';

apiDoc({
  method: 'get',
  path: '/api/status',
  summary: 'Zone controller status and configuration',
  responses: {
    200: {
      name: 'ZoneControllerStatusResponse',
      schema: zoneControllerStatusResponseSchema,
      description: 'Zone controller status',
    },
    500: 'Zone controller status unavailable',
  },
});

@Controller()
export class ZctrlStatusController {
  @Get('api/status')
  async status(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    try {
      const service = await createZctrlStatusService(jobId);
      const currentZctrlUrl = `http://${req.headers.host ?? ''}`;
      const info = await service.getZctrlStatus(currentZctrlUrl);

      await logInfo('Zone controller status retrieved successfully', { jobId, appClassName: APP_CLASS_NAME });
      const parsed = zoneControllerStatusResponseSchema.parse(info);
      reply.status(HttpStatus.OK).send(parsed);
    } catch (error) {
      if (error instanceof ZctrlStatusServiceError) {
        await logError(`Zone controller status service error: ${error.message}`, {
          jobId,
          appClassName: APP_CLASS_NAME,
        });
        reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      await logError(`Unexpected error in zone controller status: ${message}`, {
        jobId,
        appClassName: APP_CLASS_NAME,
      });
      reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send({ error: 'Internal server error' });
    }
  }
}
