import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { NomadConfigSchema } from './schemas';

export const nomadManifest = definePlugin({
  ...pluginManifest,
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: NomadConfigSchema,
  routePolicy: { default: 'tenant' },
  permissions: [
    {
      resource: 'nomad',
      action: 'inspect',
      description: 'View Nomad job status, logs, allocations, and nodes, and validate or plan job specs',
      audit: 'read-only',
    },
    {
      resource: 'nomad',
      action: 'run',
      description: 'Dispatch parameterized Nomad jobs',
      audit: 'mutating',
    },
    {
      resource: 'nomad',
      action: 'manage',
      description: 'Submit and stop Nomad jobs and write Nomad variables',
      audit: 'mutating',
    },
  ],
  roleGrants: {
    operator: ['nomad:inspect', 'nomad:run', 'nomad:manage'],
  },
});

export default nomadManifest;
