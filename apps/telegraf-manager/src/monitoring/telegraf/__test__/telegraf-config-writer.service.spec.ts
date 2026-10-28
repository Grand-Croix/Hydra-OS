import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderOwnedDevicesConf, type OwnedDevice, type RenderConfig } from '../telegraf-config-renderer.service';
import { TelegrafConfigWriterService, type TelegrafConfigWriterConfig } from '../telegraf-config-writer.service';

const RENDER_CONFIG: RenderConfig = { bridge_api_url: 'http://127.0.0.1:8000' };
const DEBOUNCE = 30;

let baseDir: string;
let outputPath: string;

beforeEach(async () => {
  baseDir = await mkdtemp(join(tmpdir(), 'telegraf-writer-'));
  outputPath = join(baseDir, 'telegraf.d', 'owned.conf');
});

afterEach(async () => {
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
    ...overrides,
  });
}

describe('TelegrafConfigWriterService', () => {
  it('writes immediately on the first tick and returns true', async () => {
    const devices: OwnedDevice[] = [{ device_id: 'a' }];
    const writer = makeWriter(() => Promise.resolve(devices));

    expect(await writer.tick(0)).toBe(true);
    expect(await readFile(outputPath, 'utf8')).toBe(renderOwnedDevicesConf(devices, RENDER_CONFIG));
  });

  it('creates the output file 0o600 and its directory 0o700', async () => {
    const writer = makeWriter(() => Promise.resolve([{ device_id: 'a' }]));
    await writer.tick(0);

    const fileMode = (await stat(outputPath)).mode & 0o777;
    const dirMode = (await stat(dirname(outputPath))).mode & 0o777;
    expect(fileMode).toBe(0o600);
    expect(dirMode).toBe(0o700);
  });

  it('leaves no .tmp files after writing', async () => {
    const writer = makeWriter(() => Promise.resolve([{ device_id: 'a' }]));
    await writer.tick(0);

    const entries = await readdir(dirname(outputPath));
    expect(entries).toEqual(['owned.conf']);
  });

  it('does not rewrite when the device set is unchanged', async () => {
    const writer = makeWriter(() => Promise.resolve([{ device_id: 'a' }]));
    expect(await writer.tick(0)).toBe(true);
    expect(await writer.tick(10)).toBe(false);
    expect(await writer.tick(100)).toBe(false);
  });

  it('debounces a changed device set until the debounce window elapses', async () => {
    let devices: OwnedDevice[] = [{ device_id: 'a' }];
    const writer = makeWriter(() => Promise.resolve(devices));

    expect(await writer.tick(0)).toBe(true);
    devices = [{ device_id: 'a' }, { device_id: 'b' }];
    expect(await writer.tick(5)).toBe(false);
    expect(await writer.tick(5 + DEBOUNCE - 1)).toBe(false);
    expect(await writer.tick(5 + DEBOUNCE)).toBe(true);
    expect(await readFile(outputPath, 'utf8')).toBe(renderOwnedDevicesConf(devices, RENDER_CONFIG));
  });

  it('resets the debounce window when the device set changes again mid-window', async () => {
    let devices: OwnedDevice[] = [{ device_id: 'a' }];
    const writer = makeWriter(() => Promise.resolve(devices));

    expect(await writer.tick(0)).toBe(true);
    devices = [{ device_id: 'a' }, { device_id: 'b' }];
    expect(await writer.tick(5)).toBe(false);
    devices = [{ device_id: 'a' }, { device_id: 'c' }];
    expect(await writer.tick(20)).toBe(false);
    expect(await writer.tick(20 + DEBOUNCE - 1)).toBe(false);
    expect(await writer.tick(20 + DEBOUNCE)).toBe(true);
  });

  it('skips and returns false when isReady is false', async () => {
    const fetch = vi.fn(() => Promise.resolve([{ device_id: 'a' }]));
    const writer = makeWriter(fetch, { isReady: () => false });

    expect(await writer.tick(0)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    await expect(readFile(outputPath, 'utf8')).rejects.toThrow();
  });

  it('returns false without throwing when fetching devices fails', async () => {
    const writer = makeWriter(() => Promise.reject(new Error('boom')));

    expect(await writer.tick(0)).toBe(false);
    await expect(readFile(outputPath, 'utf8')).rejects.toThrow();
  });
});
