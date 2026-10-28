import * as path from 'node:path';

// Resolves to <repo-root>/proto in the workspace (src/ and dist/ both sit two levels under apps/bridge)
// and to /proto in the release image, where dist lives at /app/dist and path.resolve clamps at the FS root.
export const AGENT_PROTO_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'proto',
  'brokkr',
  'agent',
  'v1',
  'agent.proto',
);

export const AGENT_PROTO_INCLUDE_DIRS: readonly string[] = [
  path.dirname(AGENT_PROTO_PATH),
  path.resolve(__dirname, '..', '..', '..', '..', 'proto'),
];
