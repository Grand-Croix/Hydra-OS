// Proves the addendum dry run against a stand-in telegraf binary: a refusal is reported, an unchanged
// addendum is not checked twice, and a missing binary accepts rather than blocking every addendum.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TelegrafConfigCheck } from '../telegraf-config-check';

describe('TelegrafConfigCheck', () => {
  let dir: string;
  let calls: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'config-check-spec-'));
    calls = join(dir, 'calls');
    const bin = join(dir, 'telegraf');
    writeFileSync(
      bin,
      [
        '#!/bin/sh',
        `echo "$1 $2 $3" >> ${calls}`,
        'if grep -q urlz "$4"; then',
        '  echo "2026-01-01T00:00:00Z E! loading config file $4 failed: plugin inputs.http: fields [\\"urlz\\"] were not used" >&2',
        '  exit 1',
        'fi',
        'exit 0',
        '',
      ].join('\n'),
    );
    chmodSync(bin, 0o755);
    process.env.TELEGRAF_BIN = bin;
  });

  afterEach(() => {
    delete process.env.TELEGRAF_BIN;
    rmSync(dir, { recursive: true, force: true });
  });

  it('accepts a config telegraf loads', async () => {
    await expect(
      new TelegrafConfigCheck().check('[[inputs.http]]\nurls = ["http://10.0.0.9/x"]\n'),
    ).resolves.toBeNull();
    expect(readFileSync(calls, 'utf8')).toBe('config check --config\n');
  });

  it('reports why telegraf refuses a config, without the temp file path', async () => {
    const refusal = await new TelegrafConfigCheck().check('[[inputs.http]]\nurlz = ["http://10.0.0.9/x"]\n');

    expect(refusal).toBe('loading config file addendum failed: plugin inputs.http: fields ["urlz"] were not used');
  });

  it('runs telegraf once for an addendum, whether snapshots carrying it arrive together or later', async () => {
    const check = new TelegrafConfigCheck();
    const toml = '[[inputs.http]]\nurlz = ["http://10.0.0.9/x"]\n';

    const [first, second] = await Promise.all([check.check(toml), check.check(toml)]);
    const third = await check.check(toml);

    expect(new Set([first, second, third]).size).toBe(1);
    expect(readFileSync(calls, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('accepts when no telegraf binary is installed, leaving the validator as the only gate', async () => {
    process.env.TELEGRAF_BIN = join(dir, 'missing');

    await expect(
      new TelegrafConfigCheck().check('[[inputs.http]]\nurlz = ["http://10.0.0.9/x"]\n'),
    ).resolves.toBeNull();
  });

  it('runs telegraf again for an addendum whose check was cut short, instead of remembering that as acceptance', async () => {
    const killed = join(dir, 'telegraf-killed');
    writeFileSync(killed, ['#!/bin/sh', `echo run >> ${calls}`, 'kill -TERM $$', ''].join('\n'));
    chmodSync(killed, 0o755);
    process.env.TELEGRAF_BIN = killed;
    const check = new TelegrafConfigCheck();
    const toml = '[[inputs.http]]\nurls = ["http://10.0.0.9/x"]\n';

    await expect(check.check(toml)).resolves.toBeNull();
    await expect(check.check(toml)).resolves.toBeNull();

    expect(readFileSync(calls, 'utf8').trim().split('\n')).toHaveLength(2);
  });
});
