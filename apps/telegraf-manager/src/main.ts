import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { AppModule } from './app.module';
import { loadTelegrafManagerConfig } from './config/telegraf-manager.config';

async function bootstrap(): Promise<void> {
  const logger = new Logger('telegraf-manager');
  const config = loadTelegrafManagerConfig();

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    logger: config.logLevels,
  });

  // Own the shutdown path explicitly; do not enableShutdownHooks (it installs competing signal
  // listeners + process.exit(0)).
  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  await app.listen({ port: config.port, host: config.host });
  logger.log(`telegraf-manager listening on ${config.host}:${config.port}, zctrl=${config.zctrlApiUrl}`);
}

void bootstrap();
