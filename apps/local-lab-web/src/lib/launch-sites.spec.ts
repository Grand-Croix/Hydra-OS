import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = fileURLToPath(new URL('..', import.meta.url));

const sources = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
  .filter((rel) => /\.tsx?$/.test(rel) && !/\.spec\.tsx?$/.test(rel))
  .map((rel) => ({ rel: rel.split('\\').join('/'), body: readFileSync(`${srcDir}${rel}`, 'utf8') }));

describe('stack-op launch sites', () => {
  it('builds the startStackRun mutation in exactly one file, the launcher hook', () => {
    expect(sources.filter(({ body }) => body.includes('startStackRun.useMutation(')).map(({ rel }) => rel)).toEqual([
      'lib/use-launch-op.tsx',
    ]);
  });

  it('reads source at all, so an empty match above cannot pass by accident', () => {
    expect(sources.some(({ body }) => body.includes('purgeTestRuns.useMutation('))).toBe(true);
  });
});
