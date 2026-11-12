// Bridge dependency boundary rules.
// Phase 0: report violations as warnings without blocking CI.
const path = require('node:path');
const { scanBridgeFiles } = require('./apps/bridge/tools/tiers.cjs');
// Convert tier patterns into dependency-cruiser path patterns.
const bridgeSrc = '^apps/bridge/src/';

// Build tier patterns from files classified by the shared tier function.
const filesByTier = {
  core: [],
  foundation: [],
  features: [],
  workflows: [],
  app: [],
};

for (const file of scanBridgeFiles()) {
  filesByTier[file.category].push(file.path);
}
const tierPaths = (name) =>
  filesByTier[name].map((file) => bridgeSrc + file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$').join('|');

const corePaths = tierPaths('core');
const foundationPaths = tierPaths('foundation');
const appPaths = tierPaths('app');
const workflowPaths = tierPaths('workflows');
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'warn',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'core-only-core',
      severity: 'warn',
      from: {
        path: corePaths,
      },
      to: {
        path: bridgeSrc,
        pathNot: corePaths,
      },
    },
    {
      name: 'core-no-io',
      severity: 'warn',
      from: {
        path: corePaths,
      },
      to: {
        path: '^(node:)?(net|dgram|child_process|https?|tls|fs(/promises)?)$|node_modules/(@nestjs|ioredis|bullmq)/',
      },
    },
    {
      name: 'foundation-no-services',
      severity: 'warn',
      from: {
        path: foundationPaths,
      },
      to: {
        path: bridgeSrc,
        pathNot: corePaths + '|' + foundationPaths,
      },
    },
    {
      name: 'features-no-workflows',
      severity: 'warn',
      from: {
        path: tierPaths('features'),
      },
      to: {
        path: workflowPaths,
      },
    },
    {
      name: 'nothing-imports-app',
      severity: 'warn',
      from: {
        path: [corePaths, foundationPaths, tierPaths('features'), workflowPaths].join('|'),
      },
      to: {
        path: appPaths,
      },
    },
    {
      name: 'packages-not-apps',
      severity: 'warn',
      from: {
        path: '^packages/',
      },
      to: {
        path: '^apps/',
      },
    },
    {
      name: 'foundation-no-nest',
      severity: 'warn',
      from: {
        path: foundationPaths,
      },
      to: {
        path: '^(@nestjs/|node_modules/@nestjs/)',
      },
    },
  ],
  options: {
    tsConfig: {
      fileName: path.resolve(__dirname, 'apps/bridge/tsconfig.json'),
    },
    exclude: {
      path: 'node_modules/|__test__/|\\.(spec|test)\\.ts$',
    },
  },
};
