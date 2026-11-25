// Proves that the nightly redis backup and the release redis backup read the Redis record of the hub.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasTemplate, nomadDir, readTemplate } from './env-template-test-helpers';

const HUB_REDIS_PATH = /^\s*redis_path\s*=\s*(?:var\.cutover \? )?"etc\/data\/([^"]+)"/m;

function hubRedisPaths(): string[] {
  return readdirSync(nomadDir)
    .filter((name) => name.endsWith('.hcl'))
    .flatMap((name) => HUB_REDIS_PATH.exec(readTemplate(name))?.[1] ?? []);
}

describe.skipIf(!hasTemplate('redis-backup.hcl'))('redis path of the backups', () => {
  it('finds one redis_path in the job specs', () => {
    expect(hubRedisPaths()).toHaveLength(1);
  });

  it('reads the nightly dump from the redis_path of the hub', () => {
    const paths = [...readTemplate('redis-backup.hcl').matchAll(/secret "etc\/data\/([^"]*redis-io[^"]*)"/g)];
    expect(paths.map((match) => match[1])).toEqual(hubRedisPaths());
  });

  it('reads the release snapshot from the redis_path of the hub', () => {
    const ops = readFileSync(resolve(nomadDir, '../taskfiles/ops.yml'), 'utf8');
    const task = ops.slice(ops.indexOf('\n  redis-release-backup:'), ops.indexOf('\n  db-migration-rehearsal:'));
    const paths = [...task.matchAll(/-field='redis_url' (\S+)/g)].map((match) => match[1]);
    expect(paths).toEqual(hubRedisPaths());
  });
});
