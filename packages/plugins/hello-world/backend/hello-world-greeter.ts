import { Inject, Injectable } from '@nestjs/common';

import type { HelloWorldGreeter } from '../manifest';
import { HelloWorldConfig } from '../schemas';
import { HELLO_WORLD_CONFIG_TOKEN } from './hello-world.service';

@Injectable()
export class HelloWorldGreeterService implements HelloWorldGreeter {
  constructor(@Inject(HELLO_WORLD_CONFIG_TOKEN) private readonly config: HelloWorldConfig) {}

  greet(name: string): string {
    return `${this.config.messagePrefix}hello, ${name}`;
  }
}
