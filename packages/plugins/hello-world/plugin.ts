import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { HelloWorldConfigSchema } from './schemas';

// Never references frontend code — that lives behind the `./frontend-manifest` subpath so apps/web doesn't pull NestJS.
export const helloWorldManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_hello_world',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: HelloWorldConfigSchema,
  routePolicy: { default: 'tenant' },
});

export default helloWorldManifest;
