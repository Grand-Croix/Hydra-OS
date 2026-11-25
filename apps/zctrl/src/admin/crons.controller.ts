import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';

import { apiDoc } from '../docs/api-doc.js';
import type { CronStateProvider } from './cron-state.js';
import { CRON_STATE_PROVIDER } from './cron-state.js';
import { renderCronStatesJson } from './wire-format.js';

apiDoc({
  method: 'get',
  path: '/admin/crons',
  summary: 'List scheduled-job state',
  responses: { 200: 'Cron job states' },
});

@Controller('admin')
export class CronsController {
  constructor(@Inject(CRON_STATE_PROVIDER) private readonly cronStateProvider: CronStateProvider) {}

  @Get('crons')
  listCrons(@Res() reply: FastifyReply): void {
    const body = renderCronStatesJson(this.cronStateProvider.states());
    // A Buffer body keeps Fastify from appending `; charset=utf-8` to the Content-Type: the response must be byte-identical to Python's, headers included.
    reply.status(200).header('Content-Type', 'application/json').send(Buffer.from(body, 'utf8'));
  }
}
