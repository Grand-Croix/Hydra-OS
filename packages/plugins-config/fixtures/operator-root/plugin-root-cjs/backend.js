const { definePlugin } = require('@hydrahost/plugin-sdk');
const { Injectable, Logger, Module } = require('@nestjs/common');
const { z } = require('zod');

class RootCjsService {
  onModuleInit() {
    new Logger('root-cjs').log('root-cjs ready');
  }
}
Injectable()(RootCjsService);

class RootCjsModule {}
Module({ providers: [RootCjsService] })(RootCjsModule);

module.exports = definePlugin({
  id: 'root-cjs',
  version: '1.0.0',
  configSchema: z.object({ greeting: z.string().default('hello') }),
  backendModule: () => Promise.resolve(RootCjsModule),
});
