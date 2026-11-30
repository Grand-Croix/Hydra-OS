import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiscoveryFlavor } from '@repo/utils';
import { zctrlInstanceVersion } from '../../common/redis/redis-keys.js';
import { getDiscoverySyncRecord, resetDiscoverySyncRecordForTests } from '../../composition/discovery-sync-holder.js';
import { resetDiscoveryFileConfig } from '../../download/discovery.config.js';
import { resetLeaderConfigForTests } from '../../leader-election/leader-election.config.js';
import type { FetchLike } from '../hydraos-live-https-sync.service.js';
import {
  HydraOsLiveHTTPSSyncService,
  buildArchCacheDir,
  classifyDownloadVerification,
  decideCacheAction,
  HTTPSSyncError,
} from '../hydraos-live-https-sync.service.js';
import type { SyncVersionCache } from '../discovery-sync.js';
import { discoverySyncVersionKey, resetDiscoverySyncQueueForTests, syncDiscoveryImages } from '../discovery-sync.js';
import { resetPersistentStorageConfig, resetStorageConfig, resetSyncConfig } from '../sync.config.js';
import { logError, logInfo } from '../sync.logger.js';

vi.mock('../sync.logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../sync.logger.js')>();
  return { ...actual, logError: vi.fn(actual.logError), logInfo: vi.fn(actual.logInfo) };
});

function sha256Hex(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

const ROOT_URL = 'https://assets.test/brokkr-live';

function versionKeyFor(flavor: DiscoveryFlavor, rootUrl: string): string {
  return zctrlInstanceVersion('zctrl-test', discoverySyncVersionKey(flavor, rootUrl));
}

class FakeVersionCache implements SyncVersionCache {
  store = new Map<string, string>();
  deletes: string[] = [];
  sets: [string, string, number | null][] = [];

  get(key: string): Promise<string | null> {
    return Promise.resolve(this.store.get(key) ?? null);
  }

  set(key: string, value: string, ttl: number | null = null): Promise<boolean> {
    this.store.set(key, value);
    this.sets.push([key, value, ttl]);
    return Promise.resolve(true);
  }

  delete(key: string): Promise<number> {
    this.deletes.push(key);
    return Promise.resolve(this.store.delete(key) ? 1 : 0);
  }
}

describe('pure sync helpers', () => {
  it('buildArchCacheDir joins the flavor and arch subdirs', () => {
    expect(buildArchCacheDir('/brokkr/brokkr-live', 'light', 'arm64')).toBe('/brokkr/brokkr-live/light/arm64');
  });

  it('classifyDownloadVerification checks size before sha', () => {
    expect(classifyDownloadVerification(10, 'aa', 11, 'bb')).toBe('size_mismatch');
    expect(classifyDownloadVerification(10, 'aa', 10, 'bb')).toBe('sha256_mismatch');
    expect(classifyDownloadVerification(10, 'aa', 10, 'aa')).toBe('ok');
    expect(classifyDownloadVerification(10, 'aa', 0, '')).toBe('ok');
  });

  describe('decideCacheAction', () => {
    const disk = { size: 10, mtimeMs: 1000 };
    const cached = { sha256sum: 'x', mtime_ms: 1000 };

    it('downloads when there is no trustworthy manifest sha, a different recorded sha, or no file', () => {
      expect(decideCacheAction({ size: 10 }, cached, disk, false)).toBe('download');
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, null, disk, false)).toBe('download');
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, { ...cached, sha256sum: 'y' }, disk, false)).toBe(
        'download',
      );
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, cached, null, false)).toBe('download');
    });

    it('downloads without judging the cached file when the manifest size is not numeric', () => {
      for (const size of ['abc', '10', {}, [], null]) {
        expect(decideCacheAction({ sha256sum: 'x', size }, cached, disk, false)).toBe('download');
      }
    });

    it('marks the cache stale when metadata claims the manifest sha but the on-disk size disagrees', () => {
      expect(decideCacheAction({ sha256sum: 'x', size: 11 }, cached, disk, false)).toBe('stale');
      expect(decideCacheAction({ sha256sum: 'x', size: 11 }, cached, disk, true)).toBe('stale');
    });

    it('verifies by hash when asked to, or when the recorded mtime is missing or drifted', () => {
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, cached, disk, true)).toBe('verify');
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, { sha256sum: 'x' }, disk, false)).toBe('verify');
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, cached, { size: 10, mtimeMs: 2000 }, false)).toBe(
        'verify',
      );
    });

    it('skips only when sha, on-disk size and recorded mtime all agree', () => {
      expect(decideCacheAction({ sha256sum: 'x', size: 10 }, cached, disk, false)).toBe('skip');
    });

    it('treats an absent or zero manifest size as unchecked', () => {
      expect(decideCacheAction({ sha256sum: 'x' }, cached, disk, false)).toBe('skip');
      expect(decideCacheAction({ sha256sum: 'x', size: 0 }, cached, disk, false)).toBe('skip');
    });

    it('coerces boolean sizes the same way download verification does', () => {
      expect(decideCacheAction({ sha256sum: 'x', size: false }, cached, disk, false)).toBe('skip');
      expect(decideCacheAction({ sha256sum: 'x', size: true }, cached, disk, false)).toBe('stale');
    });
  });
});

describe('HydraOsLiveHTTPSSyncService', () => {
  let baseDir: string;

  beforeEach(async () => {
    baseDir = await mkdtemp(join(tmpdir(), 'hydraos-sync-'));
    process.env.PERSISTENT_STORAGE_PATH = baseDir;
    process.env.HTTPS_RETRY_ATTEMPTS = '2';
    process.env.HTTPS_RETRY_DELAY = '0';
    process.env.BROKKR_LIVE_VERSION = '1.2.3';
    resetPersistentStorageConfig();
    resetStorageConfig();
    resetSyncConfig();
  });

  afterEach(async () => {
    delete process.env.PERSISTENT_STORAGE_PATH;
    delete process.env.HTTPS_RETRY_ATTEMPTS;
    delete process.env.HTTPS_RETRY_DELAY;
    delete process.env.DISCOVERY_ARCHITECTURES;
    delete process.env.DISCOVERY_BASE_URL;
    delete process.env.BROKKR_LIVE_VERSION;
    resetPersistentStorageConfig();
    resetStorageConfig();
    resetSyncConfig();
    resetDiscoveryFileConfig();
    await rm(baseDir, { recursive: true, force: true });
  });

  function makeFetch(routes: Record<string, () => Response>): FetchLike {
    return (input) => {
      const url = String(input);
      for (const [suffix, make] of Object.entries(routes)) {
        if (url.endsWith(suffix)) return Promise.resolve(make());
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    };
  }

  it('requests the light tree under a suffixed version segment without doubling an aliased version', async () => {
    process.env.DISCOVERY_BASE_URL = ROOT_URL;
    process.env.BROKKR_LIVE_VERSION = 'latest-prod-light';
    process.env.DISCOVERY_ARCHITECTURES = 'arm64';
    resetSyncConfig();
    resetDiscoveryFileConfig();
    const content = 'image';
    const manifest = {
      version: '1.2.3-light',
      files: [{ name: 'vmlinuz', size: content.length, sha256sum: sha256Hex(content) }],
    };
    const requested: string[] = [];
    const fetchFn: FetchLike = (input) => {
      const url = String(input);
      requested.push(url);
      return Promise.resolve(
        new Response(url.endsWith('/manifest.json') ? JSON.stringify(manifest) : content, { status: 200 }),
      );
    };

    await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('light');

    expect(requested).toEqual([
      'https://assets.test/brokkr-live/latest-prod-light/arm64/manifest.json',
      'https://assets.test/brokkr-live/1.2.3-light/arm64/vmlinuz',
    ]);
  });

  it('downloads manifest files, verifies sha256, and writes cache metadata', async () => {
    const isoContent = 'fake-iso-bytes';
    const manifest = {
      version: '1.0.4',
      architecture: 'amd64',
      files: [{ name: 'brokkr-live-amd64.iso', size: isoContent.length, sha256sum: sha256Hex(isoContent) }],
    };
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      '/amd64/brokkr-live-amd64.iso': () => new Response(isoContent, { status: 200 }),
    });

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    const synced = await service.syncDiscoveryImages('full');

    expect(synced).toBe(1);
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    expect(await readFile(join(archDir, 'brokkr-live-amd64.iso'), 'utf-8')).toBe(isoContent);
    const metadata = JSON.parse(await readFile(join(archDir, '.cache_metadata.json'), 'utf-8'));
    expect(metadata['brokkr-live-amd64.iso'].sha256sum).toBe(sha256Hex(isoContent));
  });

  it('iterates architectures from DISCOVERY_ARCHITECTURES, not a hardcoded list', async () => {
    process.env.DISCOVERY_ARCHITECTURES = 'amd64,riscv64';
    resetDiscoveryFileConfig();

    const iso = 'bytes';
    const manifestFor = (arch: string): string =>
      JSON.stringify({ files: [{ name: `f-${arch}.iso`, size: iso.length, sha256sum: sha256Hex(iso) }] });
    const requested: string[] = [];
    const fetchFn: FetchLike = (input) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/amd64/manifest.json'))
        return Promise.resolve(new Response(manifestFor('amd64'), { status: 200 }));
      if (url.endsWith('/riscv64/manifest.json'))
        return Promise.resolve(new Response(manifestFor('riscv64'), { status: 200 }));
      if (url.endsWith('.iso')) return Promise.resolve(new Response(iso, { status: 200 }));
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    const synced = await service.syncDiscoveryImages('full');

    expect(requested.some((u) => u.endsWith('/riscv64/manifest.json'))).toBe(true);
    expect(requested.some((u) => u.endsWith('/arm64/manifest.json'))).toBe(false);
    expect(synced).toBe(2);
  });

  it('drops path-traversal arch names from DISCOVERY_ARCHITECTURES before they reach join()', async () => {
    process.env.DISCOVERY_ARCHITECTURES = 'amd64,..';
    resetDiscoveryFileConfig();

    const iso = 'bytes';
    const manifest = JSON.stringify({ files: [{ name: 'f.iso', size: iso.length, sha256sum: sha256Hex(iso) }] });
    const requested: string[] = [];
    const fetchFn: FetchLike = (input) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/amd64/manifest.json')) return Promise.resolve(new Response(manifest, { status: 200 }));
      if (url.endsWith('.iso')) return Promise.resolve(new Response(iso, { status: 200 }));
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    const synced = await service.syncDiscoveryImages('full');

    expect(requested.some((u) => u.includes('/../'))).toBe(false);
    expect(synced).toBe(1);
    expect(await readdir(baseDir)).not.toContain('.cache_metadata.json');
  });

  it('throws HTTPSSyncError on sha256 mismatch and removes the temp file', async () => {
    const manifest = {
      files: [{ name: 'brokkr-live-amd64.iso', size: 4, sha256sum: 'deadbeef' }],
    };
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      '/amd64/brokkr-live-amd64.iso': () => new Response('blob', { status: 200 }),
    });

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await expect(service.syncDiscoveryImages('full')).rejects.toThrow('sha256sum mismatch');

    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    const leftover = await readdir(archDir);
    expect(leftover).not.toContain('brokkr-live-amd64.iso.tmp');
    expect(leftover).not.toContain('brokkr-live-amd64.iso');
  });

  it('throws HTTPSSyncError on size mismatch', async () => {
    const content = 'blob';
    const manifest = {
      files: [{ name: 'f.iso', size: 999, sha256sum: sha256Hex(content) }],
    };
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      '/amd64/f.iso': () => new Response(content, { status: 200 }),
    });

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await expect(service.syncDiscoveryImages('full')).rejects.toThrow('Size mismatch');
  });

  it('rejects a downloadable manifest entry that has no sha256sum and caches nothing', async () => {
    const content = 'unverified';
    const manifest = {
      files: [{ name: 'no-sha.iso', size: content.length }],
    };
    let downloadAttempts = 0;
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      '/amd64/no-sha.iso': () => {
        downloadAttempts += 1;
        return new Response(content, { status: 200 });
      },
    });

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await expect(service.syncDiscoveryImages('full')).rejects.toThrow(HTTPSSyncError);

    expect(downloadAttempts).toBe(0);
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    const leftover = await readdir(archDir).catch(() => [] as string[]);
    expect(leftover).not.toContain('no-sha.iso');
    expect(leftover).not.toContain('.cache_metadata.json');
  });

  it('allows a no-sha entry through the local-simulation escape hatch', async () => {
    process.env.LOCAL_SIMULATION_ENABLED = 'true';
    resetSyncConfig();
    try {
      const content = 'sim-bytes';
      const manifest = { files: [{ name: 'sim.iso', size: content.length }] };
      const fetchFn = makeFetch({
        '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
        '/amd64/sim.iso': () => new Response(content, { status: 200 }),
      });

      const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
      await service.syncDiscoveryImages('full');

      const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
      expect(await readFile(join(archDir, 'sim.iso'), 'utf-8')).toBe(content);
      const metadata = JSON.parse(await readFile(join(archDir, '.cache_metadata.json'), 'utf-8'));
      expect(metadata['sim.iso'].sha256sum).toBe(sha256Hex(content));
    } finally {
      delete process.env.LOCAL_SIMULATION_ENABLED;
      resetSyncConfig();
    }
  });

  it('rejects a manifest filename containing path traversal and writes nothing outside the cache dir', async () => {
    const traversalName = '../../../../escape.iso';
    const content = 'evil';
    const manifest = {
      files: [{ name: traversalName, size: content.length, sha256sum: sha256Hex(content) }],
    };
    let downloadAttempts = 0;
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      'escape.iso': () => {
        downloadAttempts += 1;
        return new Response(content, { status: 200 });
      },
    });

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await expect(service.syncDiscoveryImages('full')).rejects.toThrow(HTTPSSyncError);

    expect(downloadAttempts).toBe(0);
    const escaped = await readFile(join(baseDir, 'escape.iso'), 'utf-8').then(
      () => true,
      () => false,
    );
    expect(escaped).toBe(false);
  });

  it('skips an architecture whose manifest is unavailable', async () => {
    const fetchFn = makeFetch({});
    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    expect(await service.syncDiscoveryImages('full')).toBe(0);
  });

  it('skips re-downloading files whose cached sha matches the manifest', async () => {
    const isoContent = 'cached-bytes';
    const sha = sha256Hex(isoContent);
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    await rm(archDir, { recursive: true, force: true });
    const manifest = { files: [{ name: 'f.iso', size: isoContent.length, sha256sum: sha }] };

    let downloads = 0;
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      '/amd64/f.iso': () => {
        downloads += 1;
        return new Response(isoContent, { status: 200 });
      },
    });

    const first = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await first.syncDiscoveryImages('full');
    expect(downloads).toBe(1);

    const second = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await second.syncDiscoveryImages('full');
    expect(downloads).toBe(1);
  });

  it('cleans up orphaned cache files no longer in the manifest', async () => {
    const isoContent = 'live-bytes';
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    await import('node:fs/promises').then((fs) => fs.mkdir(archDir, { recursive: true }));
    await writeFile(join(archDir, 'stale.iso'), 'old');

    const manifest = { files: [{ name: 'f.iso', size: isoContent.length, sha256sum: sha256Hex(isoContent) }] };
    const fetchFn = makeFetch({
      '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
      '/amd64/f.iso': () => new Response(isoContent, { status: 200 }),
    });

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    await service.syncDiscoveryImages('full');

    const files = await readdir(archDir);
    expect(files).toContain('f.iso');
    expect(files).not.toContain('stale.iso');
  });

  function chunkThenError(chunk: string): ReadableStream<Uint8Array> {
    let pulls = 0;
    const enc = new TextEncoder().encode(chunk);
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls === 0) {
          controller.enqueue(enc);
          pulls += 1;
        } else {
          controller.error(new Error('mid-stream stall'));
        }
      },
    });
  }

  it('resumes a partial .tmp via a Range request instead of restarting from zero', async () => {
    const full = 'abcdefghijklmnop';
    const head = full.slice(0, 6);
    const tail = full.slice(6);
    const manifest = { files: [{ name: 'f.iso', size: full.length, sha256sum: sha256Hex(full) }] };

    const ranges: (string | undefined)[] = [];
    let isoCall = 0;
    const fetchFn: FetchLike = (input, init) => {
      const url = String(input);
      if (url.endsWith('/amd64/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      if (url.endsWith('/amd64/f.iso')) {
        ranges.push((init?.headers as Record<string, string> | undefined)?.Range);
        isoCall += 1;
        if (isoCall === 1) return Promise.resolve(new Response(chunkThenError(head), { status: 200 }));
        return Promise.resolve(new Response(tail, { status: 206 }));
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    expect(await service.syncDiscoveryImages('full')).toBe(1);

    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    expect(await readFile(join(archDir, 'f.iso'), 'utf-8')).toBe(full);
    expect(ranges[0]).toBeUndefined();
    expect(ranges[1]).toBe('bytes=6-');
  });

  it('restarts cleanly when the server ignores Range and replies 200 with the full body', async () => {
    const full = 'ABCDEFGHIJ';
    const manifest = { files: [{ name: 'f.iso', size: full.length, sha256sum: sha256Hex(full) }] };
    let isoCall = 0;
    const fetchFn: FetchLike = (input) => {
      const url = String(input);
      if (url.endsWith('/amd64/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      if (url.endsWith('/amd64/f.iso')) {
        isoCall += 1;
        if (isoCall === 1) return Promise.resolve(new Response(chunkThenError(full.slice(0, 4)), { status: 200 }));
        return Promise.resolve(new Response(full, { status: 200 }));
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    expect(await service.syncDiscoveryImages('full')).toBe(1);
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    expect(await readFile(join(archDir, 'f.iso'), 'utf-8')).toBe(full);
  });

  it('finalizes a complete .tmp on a 416 without re-downloading the body', async () => {
    const full = 'complete-file-bytes';
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    await import('node:fs/promises').then((fs) => fs.mkdir(archDir, { recursive: true }));
    await writeFile(join(archDir, 'f.iso.tmp'), full);
    const manifest = { files: [{ name: 'f.iso', size: full.length, sha256sum: sha256Hex(full) }] };

    let bodyDownloads = 0;
    const fetchFn: FetchLike = (input, init) => {
      const url = String(input);
      if (url.endsWith('/amd64/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      if (url.endsWith('/amd64/f.iso')) {
        if ((init?.headers as Record<string, string> | undefined)?.Range) {
          return Promise.resolve(new Response(null, { status: 416 }));
        }
        bodyDownloads += 1;
        return Promise.resolve(new Response(full, { status: 200 }));
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    expect(await service.syncDiscoveryImages('full')).toBe(1);
    expect(bodyDownloads).toBe(0);
    expect(await readFile(join(archDir, 'f.iso'), 'utf-8')).toBe(full);
  });

  it('resumes (does not wipe) a partial when the manifest omits size (size 0)', async () => {
    const full = 'abcdefghijklmnop';
    const head = full.slice(0, 6);
    const tail = full.slice(6);
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    await import('node:fs/promises').then((fs) => fs.mkdir(archDir, { recursive: true }));
    await writeFile(join(archDir, 'f.iso.tmp'), head);
    const manifest = { files: [{ name: 'f.iso', size: 0, sha256sum: sha256Hex(full) }] };

    const ranges: (string | undefined)[] = [];
    const fetchFn: FetchLike = (input, init) => {
      const url = String(input);
      if (url.endsWith('/amd64/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      if (url.endsWith('/amd64/f.iso')) {
        ranges.push((init?.headers as Record<string, string> | undefined)?.Range);
        return Promise.resolve(new Response(tail, { status: 206 }));
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    expect(await service.syncDiscoveryImages('full')).toBe(1);
    expect(ranges[0]).toBe('bytes=6-');
    expect(await readFile(join(archDir, 'f.iso'), 'utf-8')).toBe(full);
  });

  it('discards a leftover partial whose marker sha does not match the manifest entry', async () => {
    const full = 'the-new-artifact-bytes';
    const staleSha = sha256Hex('previous-artifact-bytes');
    const archDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    await import('node:fs/promises').then((fs) => fs.mkdir(archDir, { recursive: true }));
    await writeFile(join(archDir, 'f.iso.tmp'), 'previous-artifact-partial');
    await writeFile(join(archDir, 'f.iso.tmp.sha256'), staleSha);
    const manifest = { files: [{ name: 'f.iso', size: full.length, sha256sum: sha256Hex(full) }] };

    const ranges: (string | undefined)[] = [];
    const fetchFn: FetchLike = (input, init) => {
      const url = String(input);
      if (url.endsWith('/amd64/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      if (url.endsWith('/amd64/f.iso')) {
        ranges.push((init?.headers as Record<string, string> | undefined)?.Range);
        return Promise.resolve(new Response(full, { status: 200 }));
      }
      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const service = new HydraOsLiveHTTPSSyncService('job-1', fetchFn);
    expect(await service.syncDiscoveryImages('full')).toBe(1);
    expect(ranges[0]).toBeUndefined();
    expect(await readFile(join(archDir, 'f.iso'), 'utf-8')).toBe(full);
    expect(await readdir(archDir)).not.toContain('f.iso.tmp.sha256');
  });
  it('moves a legacy arch tree under the full flavor once and reuses its cache', async () => {
    const content = 'legacy-image';
    const legacyDir = join(baseDir, 'brokkr-live', 'amd64');
    await mkdir(legacyDir, { recursive: true });
    await writeFile(join(legacyDir, 'vmlinuz'), content);
    await writeFile(
      join(legacyDir, '.cache_metadata.json'),
      JSON.stringify({ vmlinuz: { sha256sum: sha256Hex(content), filename: 'vmlinuz', size: content.length } }),
    );
    process.env.DISCOVERY_ARCHITECTURES = 'amd64';
    resetDiscoveryFileConfig();
    const manifest = { files: [{ name: 'vmlinuz', size: content.length, sha256sum: sha256Hex(content) }] };
    const requested: string[] = [];
    const fetchFn: FetchLike = (input) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      return Promise.resolve(new Response('unexpected', { status: 500 }));
    };

    const synced = await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

    expect(synced).toBe(1);
    expect(requested.filter((u) => !u.endsWith('/manifest.json'))).toEqual([]);
    expect(await readFile(join(baseDir, 'brokkr-live', 'full', 'amd64', 'vmlinuz'), 'utf-8')).toBe(content);
    await expect(stat(legacyDir)).rejects.toThrow();
  });

  it('leaves a legacy arch tree alone when the full tree already exists', async () => {
    const legacyDir = join(baseDir, 'brokkr-live', 'amd64');
    const fullDir = join(baseDir, 'brokkr-live', 'full', 'amd64');
    await mkdir(legacyDir, { recursive: true });
    await mkdir(fullDir, { recursive: true });
    await writeFile(join(legacyDir, 'stale'), 'x');
    process.env.DISCOVERY_ARCHITECTURES = 'amd64';
    resetDiscoveryFileConfig();
    const fetchFn = makeFetch({});

    await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

    expect(await readFile(join(legacyDir, 'stale'), 'utf-8')).toBe('x');
  });

  describe('on-disk cache verification', () => {
    const GOOD = 'good-bytes';
    const archDir = (): string => join(baseDir, 'brokkr-live', 'full', 'amd64');
    const dest = (): string => join(archDir(), 'vmlinuz');
    const metadataPath = (): string => join(archDir(), '.cache_metadata.json');
    const manifest = { files: [{ name: 'vmlinuz', size: GOOD.length, sha256sum: sha256Hex(GOOD) }] };

    beforeEach(() => {
      process.env.DISCOVERY_ARCHITECTURES = 'amd64';
      resetDiscoveryFileConfig();
      vi.mocked(logError).mockClear();
      vi.mocked(logInfo).mockClear();
    });

    async function seed(diskContent: string, entry: Record<string, unknown>): Promise<void> {
      await mkdir(archDir(), { recursive: true });
      await writeFile(dest(), diskContent);
      await writeFile(metadataPath(), JSON.stringify({ vmlinuz: { filename: 'vmlinuz', ...entry } }));
    }

    async function readMetadata(): Promise<Record<string, Record<string, unknown>>> {
      return JSON.parse(await readFile(metadataPath(), 'utf-8'));
    }

    function errorLinesNaming(name: string): string[] {
      return vi
        .mocked(logError)
        .mock.calls.map(([message]) => message)
        .filter((message) => message.includes(name));
    }

    function infoLinesNaming(name: string): string[] {
      return vi
        .mocked(logInfo)
        .mock.calls.map(([message]) => message)
        .filter((message) => message.includes(name));
    }

    function countingFetch(
      body: () => string,
      onFetch: () => void = () => {},
    ): { fetchFn: FetchLike; count: () => number } {
      let downloads = 0;
      const fetchFn = makeFetch({
        '/amd64/manifest.json': () => new Response(JSON.stringify(manifest), { status: 200 }),
        '/amd64/vmlinuz': () => {
          downloads += 1;
          onFetch();
          return new Response(body(), { status: 200 });
        },
      });
      return { fetchFn, count: () => downloads };
    }

    it('deletes and re-downloads a cached file whose bytes no longer match even though metadata claims the manifest sha', async () => {
      await seed('stale', { sha256sum: sha256Hex(GOOD), size: GOOD.length });
      const staleStat = await stat(dest());
      await writeFile(
        metadataPath(),
        JSON.stringify({
          vmlinuz: { filename: 'vmlinuz', sha256sum: sha256Hex(GOOD), size: GOOD.length, mtime_ms: staleStat.mtimeMs },
        }),
      );
      const { fetchFn, count } = countingFetch(() => GOOD);

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(count()).toBe(1);
      expect(await readFile(dest(), 'utf-8')).toBe(GOOD);
      expect(errorLinesNaming('vmlinuz')).toHaveLength(1);
      const entry = (await readMetadata()).vmlinuz;
      expect(entry?.size).toBe(GOOD.length);
      expect(entry?.mtime_ms).toBe((await stat(dest())).mtimeMs);
    });

    it('hashes and replaces same-size stale bytes when the on-disk mtime drifted from the recorded one', async () => {
      const sameLength = 'evil-bytes';
      await seed(sameLength, { sha256sum: sha256Hex(GOOD), size: GOOD.length });
      const drifted = (await stat(dest())).mtimeMs - 5000;
      await writeFile(
        metadataPath(),
        JSON.stringify({ vmlinuz: { sha256sum: sha256Hex(GOOD), size: GOOD.length, mtime_ms: drifted } }),
      );
      const { fetchFn, count } = countingFetch(() => GOOD);

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(count()).toBe(1);
      expect(await readFile(dest(), 'utf-8')).toBe(GOOD);
      expect(errorLinesNaming('vmlinuz')).toHaveLength(1);
    });

    it('only catches same-size same-mtime corruption when the caller asks for an on-disk verify', async () => {
      await seed('evil-bytes', {});
      const fixed = new Date('2026-01-01T00:00:00Z');
      await utimes(dest(), fixed, fixed);
      const recorded = (await stat(dest())).mtimeMs;
      await writeFile(
        metadataPath(),
        JSON.stringify({ vmlinuz: { sha256sum: sha256Hex(GOOD), size: GOOD.length, mtime_ms: recorded } }),
      );
      const { fetchFn, count } = countingFetch(() => GOOD);

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');
      expect(count()).toBe(0);
      expect(await readFile(dest(), 'utf-8')).toBe('evil-bytes');

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full', { verifyOnDisk: true });
      expect(count()).toBe(1);
      expect(await readFile(dest(), 'utf-8')).toBe(GOOD);
      expect(errorLinesNaming('vmlinuz')).toHaveLength(1);
    });

    it('serves nothing rather than stale bytes while the replacement downloads', async () => {
      await seed('stale', { sha256sum: sha256Hex(GOOD), size: GOOD.length, mtime_ms: 0 });
      let destExistedDuringFetch: boolean | null = null;
      let metadataKeysDuringFetch: string[] | null = null;
      const { fetchFn } = countingFetch(
        () => GOOD,
        () => {
          destExistedDuringFetch = existsSync(dest());
          const persisted: Record<string, unknown> = JSON.parse(readFileSync(metadataPath(), 'utf-8'));
          metadataKeysDuringFetch = Object.keys(persisted);
        },
      );

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(destExistedDuringFetch).toBe(false);
      expect(metadataKeysDuringFetch).toEqual([]);
    });

    it('leaves a contradicted file absent when its re-download fails so the next sync fetches it fresh', async () => {
      await seed('stale', { sha256sum: sha256Hex(GOOD), size: GOOD.length, mtime_ms: 0 });
      let body = 'evil-bytes';
      const { fetchFn, count } = countingFetch(() => body);

      await expect(new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full')).rejects.toBeInstanceOf(
        HTTPSSyncError,
      );
      expect(existsSync(dest())).toBe(false);
      expect((await readMetadata()).vmlinuz).toBeUndefined();

      body = GOOD;
      vi.mocked(logError).mockClear();
      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(count()).toBe(2);
      expect(await readFile(dest(), 'utf-8')).toBe(GOOD);
      expect(errorLinesNaming('vmlinuz')).toEqual([]);
    });

    it('keeps serving the previous version until the new one is renamed in on a normal version change', async () => {
      await seed('old-version', { sha256sum: sha256Hex('old-version'), size: 'old-version'.length });
      let destExistedDuringFetch: boolean | null = null;
      const { fetchFn, count } = countingFetch(
        () => GOOD,
        () => {
          destExistedDuringFetch = existsSync(dest());
        },
      );

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(count()).toBe(1);
      expect(destExistedDuringFetch).toBe(true);
      expect(errorLinesNaming('vmlinuz')).toEqual([]);
    });

    it('fails the sync loudly on a non-numeric manifest size without deleting the cached file', async () => {
      await seed(GOOD, { sha256sum: sha256Hex(GOOD), size: GOOD.length });
      const fetchFn = makeFetch({
        '/amd64/manifest.json': () =>
          new Response(JSON.stringify({ files: [{ name: 'vmlinuz', size: 'abc', sha256sum: sha256Hex(GOOD) }] }), {
            status: 200,
          }),
        '/amd64/vmlinuz': () => new Response(GOOD, { status: 200 }),
      });

      await expect(new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full')).rejects.toThrow(
        'expected_size must be a number',
      );
      expect(await readFile(dest(), 'utf-8')).toBe(GOOD);
    });

    it('hashes a legacy entry without mtime once, then trusts size and mtime on later hub-triggered syncs', async () => {
      await seed(GOOD, { sha256sum: sha256Hex(GOOD) });
      const { fetchFn, count } = countingFetch(() => GOOD);

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(count()).toBe(0);
      const entry = (await readMetadata()).vmlinuz;
      expect(entry?.size).toBe(GOOD.length);
      expect(entry?.mtime_ms).toBe((await stat(dest())).mtimeMs);
      expect(infoLinesNaming('sha256 verified on disk')).toHaveLength(1);

      vi.mocked(logInfo).mockClear();
      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(count()).toBe(0);
      expect(infoLinesNaming('size+mtime match')).toHaveLength(1);
      expect(infoLinesNaming('sha256 verified on disk')).toEqual([]);
    });

    it('persists metadata for each finished file so a later failure cannot orphan it', async () => {
      const aContent = 'a-content';
      const bContent = 'b-content';
      const twoFiles = {
        files: [
          { name: 'a', size: aContent.length, sha256sum: sha256Hex(aContent) },
          { name: 'b', size: bContent.length, sha256sum: sha256Hex(bContent) },
        ],
      };
      const fetchFn = makeFetch({
        '/amd64/manifest.json': () => new Response(JSON.stringify(twoFiles), { status: 200 }),
        '/amd64/a': () => new Response(aContent, { status: 200 }),
        '/amd64/b': () => new Response('b-corrupt', { status: 200 }),
      });

      await expect(new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full')).rejects.toBeInstanceOf(
        HTTPSSyncError,
      );

      const entry = (await readMetadata()).a;
      expect(entry?.sha256sum).toBe(sha256Hex(aContent));
      expect(entry?.mtime_ms).toBe((await stat(join(archDir(), 'a'))).mtimeMs);
    });

    it('writes metadata atomically, leaving no temp file and valid json', async () => {
      const { fetchFn } = countingFetch(() => GOOD);

      await new HydraOsLiveHTTPSSyncService('job-1', fetchFn).syncDiscoveryImages('full');

      expect(await readdir(archDir())).not.toContain('.cache_metadata.json.tmp');
      expect((await readMetadata()).vmlinuz?.sha256sum).toBe(sha256Hex(GOOD));
    });
  });
});

describe('syncDiscoveryImages orchestration', () => {
  let baseDir: string;

  beforeEach(async () => {
    baseDir = await mkdtemp(join(tmpdir(), 'brokkr-discovery-sync-'));
    process.env.PERSISTENT_STORAGE_PATH = baseDir;
    process.env.BROKKR_LIVE_VERSION = '9.9.9';
    process.env.BRIDGE_HOSTNAME = 'zctrl-test';
    process.env.DISCOVERY_BASE_URL = ROOT_URL;
    resetPersistentStorageConfig();
    resetStorageConfig();
    resetSyncConfig();
    resetLeaderConfigForTests();
    resetDiscoveryFileConfig();
  });

  afterEach(async () => {
    delete process.env.PERSISTENT_STORAGE_PATH;
    delete process.env.BROKKR_LIVE_VERSION;
    delete process.env.BRIDGE_HOSTNAME;
    delete process.env.DISCOVERY_BASE_URL;
    delete process.env.DISCOVERY_FLAVORS;
    delete process.env.DISCOVERY_ARCHITECTURES;
    resetPersistentStorageConfig();
    resetStorageConfig();
    resetSyncConfig();
    resetLeaderConfigForTests();
    resetDiscoveryFileConfig();
    resetDiscoverySyncRecordForTests();
    await rm(baseDir, { recursive: true, force: true });
  });

  const VERSION_REDIS_KEY = versionKeyFor('full', ROOT_URL);

  it('syncs one tree per flavor and arch', async () => {
    process.env.DISCOVERY_FLAVORS = 'full,light';
    process.env.DISCOVERY_ARCHITECTURES = 'amd64,arm64';
    resetSyncConfig();
    resetDiscoveryFileConfig();
    const content = 'image';
    const manifest = {
      version: '9.9.9',
      files: [{ name: 'vmlinuz', size: content.length, sha256sum: sha256Hex(content) }],
    };
    const requested: string[] = [];
    const fetchFn: FetchLike = (input) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/manifest.json')) {
        return Promise.resolve(new Response(JSON.stringify(manifest), { status: 200 }));
      }
      return Promise.resolve(new Response(content, { status: 200 }));
    };
    const cache = new FakeVersionCache();

    await syncDiscoveryImages(cache, 'job-1', { syncService: new HydraOsLiveHTTPSSyncService('job-1', fetchFn) });

    expect(requested.filter((u) => u.endsWith('/manifest.json')).map((u) => new URL(u).pathname)).toEqual([
      '/brokkr-live/9.9.9-light/amd64/manifest.json',
      '/brokkr-live/9.9.9-light/arm64/manifest.json',
      '/brokkr-live/9.9.9/amd64/manifest.json',
      '/brokkr-live/9.9.9/arm64/manifest.json',
    ]);
    for (const flavor of ['light', 'full']) {
      for (const arch of ['amd64', 'arm64']) {
        expect(await readFile(join(baseDir, 'brokkr-live', flavor, arch, 'vmlinuz'), 'utf-8')).toBe(content);
      }
    }
    expect(cache.store.get(versionKeyFor('light', ROOT_URL))).toBe('9.9.9');
    expect(cache.store.get(versionKeyFor('full', ROOT_URL))).toBe('9.9.9');
  });

  it('re-syncs when the base url changes at the same version', async () => {
    const cache = new FakeVersionCache();
    cache.store.set(versionKeyFor('full', 'https://old.test/brokkr-live'), '9.9.9');
    const fs = await import('node:fs/promises');
    await fs.mkdir(join(baseDir, 'brokkr-live', 'full', 'amd64'), { recursive: true });
    await writeFile(join(baseDir, 'brokkr-live', 'full', 'amd64', 'f.iso'), 'data');

    const syncService = { syncDiscoveryImages: vi.fn(async () => 1) };
    await syncDiscoveryImages(cache, 'job-1', { syncService });

    expect(syncService.syncDiscoveryImages).toHaveBeenCalledWith('full');
    expect(cache.store.get(VERSION_REDIS_KEY)).toBe('9.9.9');
  });

  it('asks the sync service for an on-disk verify when the caller requests one', async () => {
    const cache = new FakeVersionCache();
    const syncService = { syncDiscoveryImages: vi.fn(async () => 1) };

    await syncDiscoveryImages(cache, 'j', { verifyOnDisk: true, syncService });

    expect(syncService.syncDiscoveryImages).toHaveBeenCalledWith('full', { verifyOnDisk: true });
  });

  it('skips a flavor whose version is cached and syncs the one that is not', async () => {
    process.env.DISCOVERY_FLAVORS = 'light,full';
    resetSyncConfig();
    const cache = new FakeVersionCache();
    cache.store.set(versionKeyFor('light', ROOT_URL), '9.9.9');
    const fs = await import('node:fs/promises');
    await fs.mkdir(join(baseDir, 'brokkr-live', 'light', 'amd64'), { recursive: true });
    await writeFile(join(baseDir, 'brokkr-live', 'light', 'amd64', 'f.iso'), 'data');

    const syncService = { syncDiscoveryImages: vi.fn(async () => 1) };
    await syncDiscoveryImages(cache, 'job-1', { syncService });

    expect(syncService.syncDiscoveryImages.mock.calls).toEqual([['full']]);
    expect(cache.store.get(versionKeyFor('full', ROOT_URL))).toBe('9.9.9');
  });

  it('skips the sync when the cached version matches and files exist on disk', async () => {
    const cache = new FakeVersionCache();
    cache.store.set(VERSION_REDIS_KEY, '9.9.9');
    const fs = await import('node:fs/promises');
    await fs.mkdir(join(baseDir, 'brokkr-live', 'full', 'amd64'), { recursive: true });
    await writeFile(join(baseDir, 'brokkr-live', 'full', 'amd64', 'f.iso'), 'data');

    const syncService = { syncDiscoveryImages: vi.fn(async () => 1) };
    await syncDiscoveryImages(cache, 'job-1', { syncService });
    expect(syncService.syncDiscoveryImages).not.toHaveBeenCalled();
  });

  it('re-syncs when the cached version matches but the directory is empty', async () => {
    const cache = new FakeVersionCache();
    cache.store.set(VERSION_REDIS_KEY, '9.9.9');
    const fs = await import('node:fs/promises');
    await fs.mkdir(join(baseDir, 'brokkr-live'), { recursive: true });

    const syncService = { syncDiscoveryImages: vi.fn(async () => 1) };
    await syncDiscoveryImages(cache, 'job-1', { syncService });
    expect(syncService.syncDiscoveryImages).toHaveBeenCalledTimes(1);
    expect(syncService.syncDiscoveryImages).toHaveBeenCalledWith('full');
    expect(cache.deletes).toContain(VERSION_REDIS_KEY);
  });

  it('runs the sync and stores the version when files were synced', async () => {
    const cache = new FakeVersionCache();
    const syncService = { syncDiscoveryImages: vi.fn(async () => 2) };
    await syncDiscoveryImages(cache, 'job-1', { syncService });
    expect(syncService.syncDiscoveryImages).toHaveBeenCalledTimes(1);
    expect(cache.store.get(VERSION_REDIS_KEY)).toBe('9.9.9');
  });

  it('does not cache the version when the sync produced no files', async () => {
    const cache = new FakeVersionCache();
    const syncService = { syncDiscoveryImages: vi.fn(async () => 0) };
    await syncDiscoveryImages(cache, 'job-1', { syncService });
    expect(cache.store.has(VERSION_REDIS_KEY)).toBe(false);
  });

  it('force clears the version cache before checking', async () => {
    const cache = new FakeVersionCache();
    cache.store.set(VERSION_REDIS_KEY, '9.9.9');
    const fs = await import('node:fs/promises');
    await fs.mkdir(join(baseDir, 'brokkr-live', 'full', 'amd64'), { recursive: true });
    await writeFile(join(baseDir, 'brokkr-live', 'full', 'amd64', 'f.iso'), 'data');

    const syncService = { syncDiscoveryImages: vi.fn(async () => 1) };
    await syncDiscoveryImages(cache, 'job-1', { force: true, syncService });
    expect(cache.deletes[0]).toBe(VERSION_REDIS_KEY);
    expect(syncService.syncDiscoveryImages).toHaveBeenCalledTimes(1);
  });

  it('propagates sync service failures and records a failed outcome with the error', async () => {
    const cache = new FakeVersionCache();
    const syncService = {
      syncDiscoveryImages: vi.fn(async () => {
        throw new HTTPSSyncError('boom');
      }),
    };
    await expect(syncDiscoveryImages(cache, 'job-1', { syncService })).rejects.toThrow('boom');

    expect(getDiscoverySyncRecord()).toMatchObject({
      outcome: 'failed',
      error: 'boom',
      baseUrl: ROOT_URL,
      version: '9.9.9',
      flavors: ['full'],
    });
  });

  it('records an ok outcome after a pass that synced files', async () => {
    const before = Date.now();
    const syncService = { syncDiscoveryImages: vi.fn(async () => 2) };

    await syncDiscoveryImages(new FakeVersionCache(), 'job-1', { syncService });

    const record = getDiscoverySyncRecord();
    expect(record).toMatchObject({
      outcome: 'ok',
      error: null,
      baseUrl: ROOT_URL,
      version: '9.9.9',
      flavors: ['full'],
    });
    expect(record?.at).toBeGreaterThanOrEqual(before);
  });

  it('records a skipped outcome when every flavor was already synced', async () => {
    const cache = new FakeVersionCache();
    cache.store.set(VERSION_REDIS_KEY, '9.9.9');
    const fs = await import('node:fs/promises');
    await fs.mkdir(join(baseDir, 'brokkr-live', 'full', 'amd64'), { recursive: true });
    await writeFile(join(baseDir, 'brokkr-live', 'full', 'amd64', 'f.iso'), 'data');

    await syncDiscoveryImages(cache, 'job-1', { syncService: { syncDiscoveryImages: vi.fn(async () => 1) } });

    expect(getDiscoverySyncRecord()).toMatchObject({ outcome: 'skipped', error: null });
  });

  it('records a failed outcome naming the flavor when a pass produced no files', async () => {
    const syncService = { syncDiscoveryImages: vi.fn(async () => 0) };

    await syncDiscoveryImages(new FakeVersionCache(), 'job-1', { syncService });

    expect(getDiscoverySyncRecord()).toMatchObject({
      outcome: 'failed',
      error: 'discovery sync produced no files for full',
    });
  });
});

describe('syncDiscoveryImages serialization', () => {
  afterEach(() => resetDiscoverySyncQueueForTests());

  it('starts the second sync after the first sync completes', async () => {
    let finishFirst = (): void => undefined;
    let markFirstStarted = (): void => undefined;
    const firstPending = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const firstStarted = new Promise<void>((resolve) => {
      markFirstStarted = resolve;
    });
    const order: string[] = [];
    const firstService = {
      syncDiscoveryImages: vi.fn(async () => {
        order.push('first');
        markFirstStarted();
        await firstPending;
        return 0;
      }),
    };
    const secondService = {
      syncDiscoveryImages: vi.fn(async () => {
        order.push('second');
        return 0;
      }),
    };

    const first = syncDiscoveryImages(new FakeVersionCache(), 'job-1', { syncService: firstService });
    const second = syncDiscoveryImages(new FakeVersionCache(), 'job-2', { syncService: secondService });
    await firstStarted;
    await new Promise((resolve) => setImmediate(resolve));

    expect(order).toEqual(['first']);
    expect(secondService.syncDiscoveryImages).not.toHaveBeenCalled();

    finishFirst();
    await Promise.all([first, second]);

    expect(order).toEqual(['first', 'second']);
  });
});
