import { defineContract, defineManifest } from '@hydrahost/plugin-sdk';

export interface HelloWorldGreeter {
  greet(name: string): string;
}

declare module '@hydrahost/plugin-sdk' {
  interface PluginContractImplementations {
    'hello-world/greeter/v1': HelloWorldGreeter;
  }
}

export const pluginManifest = defineManifest({
  id: 'hello-world',
  version: '0.1.0',
  defines: [defineContract({ id: 'hello-world/greeter/v1', cardinality: 'one', runsOn: 'hub' })],
  provides: ['hello-world/greeter/v1'],
});
