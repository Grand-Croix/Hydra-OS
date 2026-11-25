// Proves that the telemetry package ignores each probe path that the hub serves. The package cannot
// import the hub, so the paths are named in both places and this spec reads the package source.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HUB_READINESS_PATH } from '../hub-readiness.service';

const sdkSource = readFileSync(resolve(__dirname, '../../../../../packages/telemetry/src/sdk.ts'), 'utf8');

function hubProbePaths(): string[] {
  const entry = /const PROBE_PATHS[^=]*=\s*\{[^}]*?\bhub:\s*\[([^\]]*)\]/.exec(sdkSource)?.[1] ?? '';
  return [...entry.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

describe('probe paths of the hub in the telemetry package', () => {
  it('hold the readiness path that the hub serves', () => {
    expect(hubProbePaths()).toContain(HUB_READINESS_PATH);
  });

  it('hold the liveness path that the hub serves', () => {
    expect(hubProbePaths()).toContain('/healthcheck');
  });
});
