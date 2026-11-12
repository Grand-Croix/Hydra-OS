import { definePlugin } from '@hydrahost/plugin-sdk';
import { Injectable, Logger, Module } from '@nestjs/common';
import { z } from 'zod';

class RootEsmService {
  onModuleInit() {
    new Logger('root-esm').log('root-esm ready');
  }
}
Injectable()(RootEsmService);

class RootEsmModule {}
Module({ providers: [RootEsmService] })(RootEsmModule);

export default definePlugin({
  id: 'root-esm',
  version: '1.0.0',
  configSchema: z.object({}),
  backendModule: () => Promise.resolve(RootEsmModule),
});
