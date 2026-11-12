import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BootstrapExchangeError,
  persistCredential,
  readBootstrapToken,
  readPersistedCredential,
} from '../agent-credential';

describe('agent credential persistence', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-credential-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes the credential with mode 0600 inside a 0700 directory it creates', async () => {
    const path = join(dir, 'run', 'brokkr', 'agent-credential');

    await persistCredential(path, { token: 'device-token', expiresInS: 86_400 });

    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'run', 'brokkr')).mode & 0o777).toBe(0o700);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ token: 'device-token', expires_in_s: 86_400 });
  });

  it('replaces an existing file by rename, leaving no temp file and resetting a loose mode', async () => {
    const path = join(dir, 'agent-credential');
    writeFileSync(path, '{"token":"old","expires_in_s":1}');
    chmodSync(path, 0o644);
    const inodeBefore = statSync(path).ino;

    await persistCredential(path, { token: 'new-token', expiresInS: 60 });

    expect(statSync(path).ino).not.toBe(inodeBefore);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(['agent-credential']);
    await expect(readPersistedCredential(path)).resolves.toEqual({ token: 'new-token', expiresInS: 60 });
  });

  it('round-trips a persisted credential', async () => {
    const path = join(dir, 'agent-credential');
    await persistCredential(path, { token: 'device-token', expiresInS: 3600 });

    await expect(readPersistedCredential(path)).resolves.toEqual({ token: 'device-token', expiresInS: 3600 });
  });

  it('returns null when no credential has been persisted', async () => {
    await expect(readPersistedCredential(join(dir, 'missing'))).resolves.toBeNull();
  });

  it('rejects a persisted file that does not match the schema', async () => {
    const path = join(dir, 'agent-credential');
    writeFileSync(path, '{"token":"","expires_in_s":1}');

    await expect(readPersistedCredential(path)).rejects.toThrow();
  });

  it('rejects a persisted file that is not JSON', async () => {
    const path = join(dir, 'agent-credential');
    writeFileSync(path, 'not-json');

    await expect(readPersistedCredential(path)).rejects.toThrow();
  });

  it('refuses to persist an empty token', async () => {
    await expect(persistCredential(join(dir, 'agent-credential'), { token: '', expiresInS: 1 })).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('readBootstrapToken', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-bootstrap-token-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns the trimmed token', async () => {
    const path = join(dir, 'bootstrap');
    writeFileSync(path, '  boot-token\n');

    await expect(readBootstrapToken(path)).resolves.toBe('boot-token');
  });

  it('rejects a missing file', async () => {
    await expect(readBootstrapToken(join(dir, 'missing'))).rejects.toBeInstanceOf(BootstrapExchangeError);
  });

  it('rejects a whitespace-only file', async () => {
    const path = join(dir, 'bootstrap');
    writeFileSync(path, ' \n');

    await expect(readBootstrapToken(path)).rejects.toThrow(/bootstrap token file is empty/);
  });
});
