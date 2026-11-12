import { chown, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { logWarning } from '../../../logger';
import { renderOwnedDevicesConf, type OwnedDevice, type RenderConfig } from '../telegraf-config-renderer.service';
import { TelegrafConfigWriterService, type TelegrafConfigWriterConfig } from '../telegraf-config-writer.service';

vi.mock('../../../logger', () => ({ logInfo: vi.fn(), logWarning: vi.fn() }));
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  chown: vi.fn(async () => {}),
}));

const RENDER_CONFIG: RenderConfig = { bridge_api_url: 'http://127.0.0.1:8000' };
const DEBOUNCE = 30;

let baseDir: string;
let outputPath: string;

beforeEach(async () => {
  baseDir = await mkdtemp(join(tmpdir(), 'telegraf-writer-'));
  outputPath = join(baseDir, 'telegraf.d', 'owned.conf');
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(chown).mockClear();
  await rm(baseDir, { recursive: true, force: true });
});

function makeWriter(
  fetch: () => Promise<OwnedDevice[]>,
  overrides: Partial<TelegrafConfigWriterConfig> = {},
): TelegrafConfigWriterService {
  return new TelegrafConfigWriterService(fetch, {
    outputPath,
    renderConfig: RENDER_CONFIG,
    debounceSeconds: DEBOUNCE,
    fileGid: 999,
    ...overrides,
  });
}

describe('TelegrafConfigWriterService', () => {
  it('writes immediately on the first tick and returns true', async () => {
    const devices: OwnedDevice[] = [{ device_id: 'a', internal_name: 'a' }];
    const writer = makeWriter(() => Promise.resolve(devices));

    expect(await writer.tick(0)).toBe(true);
    expect(await readFile(outputPath, 'utf8')).toBe(renderOwnedDevicesConf(devices, RENDER_CONFIG));
  });

  it('keeps the output, which inlines v2c communities, from other users', async () => {
    const writer = makeWriter(() => Promise.resolve([{ device_id: 'a', internal_name: 'a' }]));
    await writer.tick(0);

    const fileMode = (await stat(outputPath)).mode & 0o777;
    const dirMode = (await stat(dirname(outputPath))).mode & 0o777;
    expect(fileMode).toBe(0o640);
    expect(dirMode).toBe(0o755);
  });

  it('hands the configured group to telegraf only when the manager runs as root and so owns the file', async () => {
    vi.spyOn(process, 'getuid').mockReturnValue(1000);
    await makeWriter(() => Promise.resolve([{ device_id: 'a', internal_name: 'a' }])).tick(0);
    expect(chown).not.toHaveBeenCalled();

    vi.spyOn(process, 'getuid').mockReturnValue(0);
    await makeWriter(() => Promise.resolve([{ device_id: 'b', internal_name: 'b' }]), { fileGid: 1234 }).tick(0);
    expect(chown).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('.owned.conf.'), -1, 1234);
  });

  it('leaves no .tmp files after writing', async () => {
    const writer = makeWriter(() => Promise.resolve([{ device_id: 'a', internal_name: 'a' }]));
    await writer.tick(0);

    const entries = await readdir(dirname(outputPath));
    expect(entries).toEqual(['owned.conf']);
  });

  it('does not rewrite when the device set is unchanged', async () => {
    const writer = makeWriter(() => Promise.resolve([{ device_id: 'a', internal_name: 'a' }]));
    expect(await writer.tick(0)).toBe(true);
    expect(await writer.tick(10)).toBe(false);
    expect(await writer.tick(100)).toBe(false);
  });

  it('debounces a changed device set until the debounce window elapses', async () => {
    let devices: OwnedDevice[] = [{ device_id: 'a', internal_name: 'a' }];
    const writer = makeWriter(() => Promise.resolve(devices));

    expect(await writer.tick(0)).toBe(true);
    devices = [
      { device_id: 'a', internal_name: 'a' },
      { device_id: 'b', internal_name: 'b' },
    ];
    expect(await writer.tick(5)).toBe(false);
    expect(await writer.tick(5 + DEBOUNCE - 1)).toBe(false);
    expect(await writer.tick(5 + DEBOUNCE)).toBe(true);
    expect(await readFile(outputPath, 'utf8')).toBe(renderOwnedDevicesConf(devices, RENDER_CONFIG));
  });

  it('resets the debounce window when the device set changes again mid-window', async () => {
    let devices: OwnedDevice[] = [{ device_id: 'a', internal_name: 'a' }];
    const writer = makeWriter(() => Promise.resolve(devices));

    expect(await writer.tick(0)).toBe(true);
    devices = [
      { device_id: 'a', internal_name: 'a' },
      { device_id: 'b', internal_name: 'b' },
    ];
    expect(await writer.tick(5)).toBe(false);
    devices = [
      { device_id: 'a', internal_name: 'a' },
      { device_id: 'c', internal_name: 'c' },
    ];
    expect(await writer.tick(20)).toBe(false);
    expect(await writer.tick(20 + DEBOUNCE - 1)).toBe(false);
    expect(await writer.tick(20 + DEBOUNCE)).toBe(true);
  });

  it('skips and returns false when isReady is false', async () => {
    const fetch = vi.fn(() => Promise.resolve([{ device_id: 'a', internal_name: 'a' }]));
    const writer = makeWriter(fetch, { isReady: () => false });

    expect(await writer.tick(0)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    await expect(readFile(outputPath, 'utf8')).rejects.toThrow();
  });

  it('warns once per change in the devices left uncollected for want of an internal name', async () => {
    vi.mocked(logWarning).mockClear();
    let devices: OwnedDevice[] = [
      { device_id: 'a', internal_name: 'a' },
      { device_id: 'b' },
      { device_id: 'c', internal_name: ' ' },
    ];
    const writer = makeWriter(() => Promise.resolve(devices));

    await writer.tick(0);
    await writer.tick(1);
    devices = [{ device_id: 'a', internal_name: 'a' }];
    await writer.tick(2);

    expect(vi.mocked(logWarning).mock.calls.map(([message]) => message)).toEqual([
      'not collecting devices without an internal name: b, c',
    ]);
  });

  it('returns false without throwing when fetching devices fails', async () => {
    const writer = makeWriter(() => Promise.reject(new Error('boom')));

    expect(await writer.tick(0)).toBe(false);
    await expect(readFile(outputPath, 'utf8')).rejects.toThrow();
  });
});
