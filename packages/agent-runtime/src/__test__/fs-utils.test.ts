import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

import { chmod, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writeFileAtomic, writeFileAtomicOrInPlace } from '../fs-utils';

const renameMock = vi.mocked(rename);
let actualRename: typeof rename;
let dir: string;

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: rename refused`), { code, syscall: 'rename' });
}

const modeOf = async (path: string) => ((await stat(path)).mode & 0o777).toString(8);

beforeEach(async () => {
  actualRename = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).rename;
  renameMock.mockReset();
  renameMock.mockImplementation(actualRename);
  dir = await mkdtemp(join(tmpdir(), 'fs-utils-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('writeFileAtomicOrInPlace', () => {
  it('renames into place and applies the requested mode when rename succeeds', async () => {
    const target = join(dir, 'hosts');
    await writeFile(target, 'old\n', { mode: 0o600 });
    await expect(writeFileAtomicOrInPlace(target, 'new\n', 0o644)).resolves.toBe('atomic');
    expect(await readFile(target, 'utf8')).toBe('new\n');
    expect(await modeOf(target)).toBe('644');
    expect(await readdir(dir)).toEqual(['hosts']);
  });

  it.each(['EBUSY', 'EXDEV'])('rewrites the existing file in place when rename fails %s', async (code) => {
    const target = join(dir, 'hosts');
    await writeFile(target, 'a much longer original body that must not leave a tail behind\n');
    await chmod(target, 0o640);
    const inodeBefore = (await stat(target)).ino;
    renameMock.mockRejectedValueOnce(errno(code));

    await expect(writeFileAtomicOrInPlace(target, 'short\n', 0o600)).resolves.toBe('in-place');

    expect(await readFile(target, 'utf8')).toBe('short\n');
    expect(await modeOf(target)).toBe('640');
    expect((await stat(target)).ino).toBe(inodeBefore);
    expect(await readdir(dir)).toEqual(['hosts']);
  });

  it('grows the file correctly on the in-place path', async () => {
    const target = join(dir, 'hosts');
    await writeFile(target, 'x\n');
    renameMock.mockRejectedValueOnce(errno('EBUSY'));
    const body = '127.0.0.1 localhost\n'.repeat(500);
    await writeFileAtomicOrInPlace(target, body, 0o644);
    expect(await readFile(target, 'utf8')).toBe(body);
  });

  it('propagates any other rename error unchanged, leaving the target and no temp file', async () => {
    const target = join(dir, 'hosts');
    await writeFile(target, 'old\n');
    const denied = errno('EACCES');
    renameMock.mockRejectedValueOnce(denied);
    await expect(writeFileAtomicOrInPlace(target, 'new\n', 0o644)).rejects.toBe(denied);
    expect(await readFile(target, 'utf8')).toBe('old\n');
    expect(await readdir(dir)).toEqual(['hosts']);
  });

  it('never creates the target on the in-place path', async () => {
    const target = join(dir, 'absent');
    renameMock.mockRejectedValueOnce(errno('EBUSY'));
    await expect(writeFileAtomicOrInPlace(target, 'new\n', 0o644)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readdir(dir)).toEqual([]);
  });
});

describe('writeFileAtomic', () => {
  it('still throws on EBUSY and cleans up its temp file', async () => {
    const target = join(dir, 'secret');
    await writeFile(target, 'old\n');
    renameMock.mockRejectedValueOnce(errno('EBUSY'));
    await expect(writeFileAtomic(target, 'new\n', 0o600)).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await readFile(target, 'utf8')).toBe('old\n');
    expect(await readdir(dir)).toEqual(['secret']);
  });
});
