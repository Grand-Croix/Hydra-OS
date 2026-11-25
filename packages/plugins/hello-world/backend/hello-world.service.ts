import { getPluginConfigToken, PLUGIN_SCHEMA_DB, PluginSchemaDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';

import { Greeting, GreetingsListResponseSchema, HelloWorldConfig } from '../schemas';

export const HELLO_WORLD_CONFIG_TOKEN = getPluginConfigToken('hello-world');

@Injectable()
export class HelloWorldService {
  constructor(
    @Inject(PLUGIN_SCHEMA_DB) private readonly db: PluginSchemaDb,
    @Inject(HELLO_WORLD_CONFIG_TOKEN) private readonly config: HelloWorldConfig,
  ) {}

  async listGreetings(): Promise<Greeting[]> {
    const rows = await this.db
      .$queryRaw<unknown>`SELECT id, message, created_at AS "createdAt" FROM greetings ORDER BY created_at ASC`;
    const greetings = GreetingsListResponseSchema.parse(rows);
    return greetings.map((g) => ({ ...g, message: `${this.config.messagePrefix}${g.message}` }));
  }
}
