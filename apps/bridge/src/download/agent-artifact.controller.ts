import { Controller, Get, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { JobIdService } from '../common/job-id.service.js';
import { sendFileAttachmentReply } from '../common/send-file.js';
import { AgentArtifactError, AgentArtifactService } from './agent-artifact.service.js';
import { logError, logInfo } from './download-logger.js';
import { errorResponse } from './error-response.js';
import { extractJobIdFromRequest } from './extract-job-id.js';

const APP_CLASS_NAME = 'routes-agent-artifact';

@Controller()
export class AgentArtifactController {
  constructor(
    private readonly jobIdService: JobIdService,
    private readonly agentArtifactService: AgentArtifactService,
  ) {}

  // Relative facts only — never the absolute bundle path (unauthenticated surface; see
  // the bridge-status.service.ts no-leak convention).
  @Get('api/agent/inventory')
  async inventory(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, async () => {
      try {
        const bundle = await this.agentArtifactService.bundleInfo();
        await reply.status(200).send({ bundle });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        logError(`Error in agent inventory request: ${message}`, { jobId, appClassName: APP_CLASS_NAME });
        await reply.status(500).send(errorResponse('Internal server error'));
      }
    });
  }

  @Get('api/agent/bundle')
  async downloadBundle(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, async () => {
      try {
        const { filePath, sizeBytes } = await this.agentArtifactService.assertBundlePresent();
        logInfo(`Serving agent bundle (${sizeBytes} bytes)`, { jobId, appClassName: APP_CLASS_NAME });
        await sendFileAttachmentReply(reply, filePath, {
          filename: 'main.js',
          mimeType: 'application/octet-stream',
        });
      } catch (e) {
        if (e instanceof AgentArtifactError) {
          logError(`Agent artifact error: ${e.message}`, { jobId, appClassName: APP_CLASS_NAME });
          await reply.status(404).send(errorResponse(e.message));
          return;
        }
        const message = e instanceof Error ? e.message : String(e);
        logError(`Error serving agent bundle: ${message}`, { jobId, appClassName: APP_CLASS_NAME });
        await reply.status(500).send(errorResponse('Internal server error'));
      }
    });
  }
}
