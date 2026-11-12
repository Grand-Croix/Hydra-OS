import { provideContract } from '@hydrahost/plugin-sdk';
import { Module } from '@nestjs/common';

import { HelloWorldGreeterService } from './hello-world-greeter';
import { HelloWorldController } from './hello-world.controller';
import { HelloWorldService } from './hello-world.service';

@Module({
  controllers: [HelloWorldController],
  providers: [
    HelloWorldService,
    HelloWorldGreeterService,
    provideContract('hello-world/greeter/v1', HelloWorldGreeterService),
  ],
})
export class HelloWorldModule {}
