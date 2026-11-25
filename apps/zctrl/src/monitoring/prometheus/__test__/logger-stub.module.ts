import { Global, Module } from '@nestjs/common';

import { ContextLogger } from '../../../logger/logger.service';

@Global()
@Module({
  providers: [{ provide: ContextLogger, useValue: new ContextLogger() }],
  exports: [ContextLogger],
})
export class LoggerStubModule {}
