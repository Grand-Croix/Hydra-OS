import { Controller, Get, Header, Req, Res, Version, VERSION_NEUTRAL } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { Request, Response } from 'express';
import { API_VERSION } from 'src/constants';
import { Public } from './auth/decorators/public.decorator';
import { HUB_READINESS_PATH, HubReadinessService } from './common/hub-readiness.service';

@Controller()
export class AppController {
  constructor(private readonly readiness: HubReadinessService) {}

  @Public()
  @TsRestHandler(contract.getHello)
  getHello() {
    return tsRestHandler(contract.getHello, async () => ({ status: 200 as const, body: 'Hello World!' }));
  }

  @Get('/healthcheck')
  @Public()
  getHealthcheck(@Res() res: Response) {
    return res.status(200).send('OK');
  }

  @Get(HUB_READINESS_PATH)
  @Public()
  @Header('Cache-Control', 'no-store')
  async getReadiness(@Res() res: Response) {
    const { httpStatus, body } = await this.readiness.check();
    return res.status(httpStatus).json(body);
  }

  @Get('/version')
  @Public()
  @Version(VERSION_NEUTRAL)
  getVersion(@Res() res: Response) {
    return res.status(200).send(`v${API_VERSION}`);
  }

  @Get('/whoami')
  @Public()
  whoami(@Req() req: Request, @Res() res: Response) {
    const ip = (req.ip ?? '').replace(/^::ffff:/, '') || 'unknown';
    return res.status(200).type('text/plain').send(`${ip}\n`);
  }
}
