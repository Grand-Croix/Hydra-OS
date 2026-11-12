import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ensureSecretDir, writeSecretFile } from '../secret-file';

const tmp = () => mkdtempSync(join(tmpdir(), 'secret-file-'));
const mode = (path: string) => statSync(path).mode & 0o777;

describe('writeSecretFile', () => {
  it('writes the file 0600 inside a 0700 dir it creates', () => {
    const file = join(tmp(), 'lib', 'index.json');
    writeSecretFile(file, '{}\n');
    expect(readFileSync(file, 'utf8')).toBe('{}\n');
    expect(mode(file)).toBe(0o600);
    expect(mode(dirname(file))).toBe(0o700);
  });

  it('tightens an existing dir to 0700 and replaces an existing file with a 0600 one', () => {
    const dir = tmp();
    chmodSync(dir, 0o755);
    const file = join(dir, 'index.json');
    writeFileSync(file, 'old', { mode: 0o644 });
    writeSecretFile(file, 'new');
    expect(readFileSync(file, 'utf8')).toBe('new');
    expect(mode(file)).toBe(0o600);
    expect(mode(dir)).toBe(0o700);
  });

  it('writes past a read-only tmp a crashed write left and leaves no tmp behind', () => {
    const file = join(tmp(), 'index.json');
    writeFileSync(`${file}.tmp`, 'torn', { mode: 0o444 });
    writeSecretFile(file, 'whole');
    expect(readFileSync(file, 'utf8')).toBe('whole');
    expect(mode(file)).toBe(0o600);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });
});

describe('ensureSecretDir', () => {
  it('creates a missing dir 0700 and tightens an existing one', () => {
    const created = join(tmp(), 'state');
    ensureSecretDir(created);
    expect(mode(created)).toBe(0o700);
    const existing = tmp();
    chmodSync(existing, 0o775);
    ensureSecretDir(existing);
    expect(mode(existing)).toBe(0o700);
  });
});
