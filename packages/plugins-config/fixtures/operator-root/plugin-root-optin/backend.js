const { definePlugin } = require('@hydrahost/plugin-sdk');
const { Injectable, Logger, Module } = require('@nestjs/common');
const { z } = require('zod');

class RootOptinService {
  onModuleInit() {
    new Logger('root-optin').log('root-optin ready');
  }
}
Injectable()(RootOptinService);

class RootOptinModule {}
Module({ providers: [RootOptinService] })(RootOptinModule);

module.exports = definePlugin({
  id: 'root-optin',
  version: '1.0.0',
  configSchema: z.object({}),
  csp: { connectSrc: ['https://optin.example.com'] },
  backendModule: () => Promise.resolve(RootOptinModule),
});
