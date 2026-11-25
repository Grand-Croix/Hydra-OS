import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ChainReachabilityInput } from '../chain-reachability-assert.js';

vi.mock('../chain-reachability-assert.js', () => ({
  assertChainReachability: vi.fn(),
}));
vi.mock('../discovery-image-assert.js', () => ({
  assertDiscoveryImages: vi.fn(),
}));
vi.mock('../ipxe-build-assert.js', () => ({
  assertIpxeBuilds: vi.fn(),
}));

vi.mock('../../ipxe/ipxe.config.js', () => ({
  getIpxeConfig: () => ({ zctrlUrl: 'https://brokkr.lan', finalBuildsDir: '/tmp/ipxe' }),
}));
vi.mock('../listen-target.js', () => ({
  resolveListenHost: () => '0.0.0.0',
}));

import type { BootFinding } from '@repo/utils';
import {
  getBootReadinessFindings,
  resetBootReadinessFindingsForTests,
} from '../../composition/boot-readiness-holder.js';
import { buildZoneCryptoBootstrapFactory } from '../../composition/zone-crypto-bootstrap-factory.js';
import { KEY_SIZE } from '../../zone-crypto/auth-dh.types.js';
import { resetZoneCryptoConfigForTests } from '../../zone-crypto/zone-crypto.config.js';
import {
  clearActiveZoneCryptoSnapshot,
  getActiveZoneCryptoSnapshot,
  whenZoneCryptoActive,
  zoneCryptoToCacheBlob,
} from '../../zone-crypto/zone-crypto.service.js';
import { assertChainReachability } from '../chain-reachability-assert.js';
import { assertDiscoveryImages } from '../discovery-image-assert.js';
import { assertIpxeBuilds } from '../ipxe-build-assert.js';
import { StartupOrchestrator } from '../orchestrator.js';
import type { StartupLogger } from '../startup-deps.types.js';
import type { BuildStartupOrchestratorArgs } from '../startup-services.js';
import { ZONE_CRYPTO_BOOTSTRAP_STOP_WAIT_MS, registerStartupTasks, zoneCryptoBootstrap } from '../startup-services.js';

function makeLogger(): StartupLogger {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
  };
}

function minimalArgs(overrides: Partial<BuildStartupOrchestratorArgs> = {}): BuildStartupOrchestratorArgs {
  const logger = makeLogger();
  const noopStart = vi.fn(async () => undefined);
  const noopStop = vi.fn(async () => undefined);
  return {
    orchestrator: new StartupOrchestrator(logger),
    logger,
    agentUnitRenderStartup: { renderAgentUnitAtStartup: vi.fn(async () => undefined) },
    sync: {
      syncConfig: { osLayerUrl: 'https://example/os' },
      validateHttpsConfig: vi.fn(),
      appConfig: {
        analyticsEnabled: true,
        zctrlSyncEnabled: false,
        environment: 'test',
        version: '0.0.0',
        host: '0.0.0.0',
        port: 5000,
        zoneId: 'zone-1',
      },
    },
    zoneCryptoBootstrap: { createBootstrap: () => ({ run: async () => undefined }) },
    deviceCredentialResolver: { builder: () => ({ get: async () => null }) as never },
    dnsServer: {
      config: { enabled: false } as never,
      createService: () => ({ name: 'dns_server', start: noopStart, stop: noopStop }),
    },
    dhcpServer: {
      config: { leaderPollMs: 2000, pruneIntervalMs: 60000, declineBackoffSeconds: 600 },
      createService: () => ({ name: 'dhcp_server', start: noopStart, stop: noopStop }),
    },
    ...overrides,
  };
}

describe('registerStartupTasks', () => {
  afterEach(() => {
    vi.clearAllMocks();
    resetBootReadinessFindingsForTests();
  });

  it('passes dnsEnabled=false and dnsAdvertised=false to chain reachability regardless of config (atom-driven at runtime)', async () => {
    const args = minimalArgs({
      dnsServer: {
        config: { enabled: true } as never,
        createService: () => ({
          name: 'dns_server',
          start: vi.fn(async () => undefined),
          stop: vi.fn(async () => undefined),
        }),
      },
    });

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');

    expect(assertChainReachability).toHaveBeenCalledTimes(1);
    const input = vi.mocked(assertChainReachability).mock.calls[0]![0] as ChainReachabilityInput;
    expect(input.dnsEnabled).toBe(false);
    expect(input.dnsAdvertised).toBe(false);
  });

  it('passes dnsAdvertised=false when DNS is disabled too', async () => {
    const args = minimalArgs({
      dnsServer: {
        config: { enabled: false } as never,
        createService: () => ({
          name: 'dns_server',
          start: vi.fn(async () => undefined),
          stop: vi.fn(async () => undefined),
        }),
      },
    });

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');

    expect(assertChainReachability).toHaveBeenCalledTimes(1);
    const input = vi.mocked(assertChainReachability).mock.calls[0]![0] as ChainReachabilityInput;
    expect(input.dnsEnabled).toBe(false);
    expect(input.dnsAdvertised).toBe(false);
  });

  it('does not block startup while bridge_sync is pending', async () => {
    let finishSync = (): void => undefined;
    const syncPending = new Promise<void>((resolve) => {
      finishSync = resolve;
    });
    let syncCompleted = false;
    const syncDiscoveryImages = vi.fn(async () => {
      await syncPending;
      syncCompleted = true;
    });
    const args = minimalArgs();
    args.sync.appConfig.zctrlSyncEnabled = true;
    args.sync.syncDiscoveryImages = syncDiscoveryImages;

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');

    expect(syncDiscoveryImages).not.toHaveBeenCalled();
    expect(assertDiscoveryImages).not.toHaveBeenCalled();

    await args.orchestrator.startBackgroundServices('job-1');
    await new Promise((resolve) => setImmediate(resolve));

    expect(syncDiscoveryImages).toHaveBeenCalledWith('job-1');
    expect(syncCompleted).toBe(false);
    expect(assertDiscoveryImages).not.toHaveBeenCalled();

    finishSync();
    await vi.waitFor(() => expect(assertDiscoveryImages).toHaveBeenCalledTimes(1));
    await args.orchestrator.stopAll('job-1');
  });

  it('logs a sync failure and skips the discovery-image assert', async () => {
    const lines: Array<{ level: string; msg: string }> = [];
    const logger: StartupLogger = {
      info: (msg) => void lines.push({ level: 'info', msg }),
      warn: (msg) => void lines.push({ level: 'warn', msg }),
      error: (msg) => void lines.push({ level: 'error', msg }),
      debug: () => undefined,
    };
    const args = minimalArgs({ logger, orchestrator: new StartupOrchestrator(logger) });
    args.sync.appConfig.zctrlSyncEnabled = true;
    args.sync.syncDiscoveryImages = vi.fn(async () => {
      throw new Error('transport down');
    });

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');
    await args.orchestrator.startBackgroundServices('job-1');
    await vi.waitFor(() =>
      expect(
        lines.some((l) => l.level === 'warn' && l.msg === 'Zone controller sync task failed: transport down'),
      ).toBe(true),
    );

    expect(assertDiscoveryImages).not.toHaveBeenCalled();
    expect(lines.some((l) => l.msg === "Background task 'bridge_sync' completed successfully")).toBe(true);
    await args.orchestrator.stopAll('job-1');
  });

  it('surfaces a strict discovery-image assert failure as a bridge_sync task failure, not a sync error', async () => {
    const lines: Array<{ level: string; msg: string }> = [];
    const logger: StartupLogger = {
      info: (msg) => void lines.push({ level: 'info', msg }),
      warn: (msg) => void lines.push({ level: 'warn', msg }),
      error: (msg) => void lines.push({ level: 'error', msg }),
      debug: () => undefined,
    };
    const args = minimalArgs({ logger, orchestrator: new StartupOrchestrator(logger) });
    args.sync.appConfig.zctrlSyncEnabled = true;
    args.sync.syncDiscoveryImages = vi.fn(async () => undefined);
    vi.mocked(assertDiscoveryImages).mockRejectedValueOnce(
      new Error('Discovery image assertion failed for arch(es): x86_64; BRIDGE_DISCOVERY_IMAGES_STRICT=true.'),
    );

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');
    await args.orchestrator.startBackgroundServices('job-1');
    await vi.waitFor(() =>
      expect(
        lines.some(
          (l) =>
            l.level === 'warn' &&
            l.msg.startsWith("Background task 'bridge_sync' failed: Discovery image assertion failed"),
        ),
      ).toBe(true),
    );

    expect(lines.some((l) => l.msg === 'Zone controller sync completed successfully')).toBe(true);
    expect(lines.some((l) => l.msg.startsWith('Zone controller sync task failed'))).toBe(false);
    await args.orchestrator.stopAll('job-1');
  });

  it('records chain_reachability findings in the boot-readiness holder', async () => {
    const findings: BootFinding[] = [{ code: 'PXE-07', severity: 'warn', message: 'brokkr.lan unresolvable' }];
    vi.mocked(assertChainReachability).mockReturnValueOnce(findings);
    const args = minimalArgs();

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');

    expect(getBootReadinessFindings()).toEqual(findings);
  });

  it('records ipxe_builds findings in the boot-readiness holder', async () => {
    const findings: BootFinding[] = [
      { code: 'PXE-01', severity: 'error', message: 'amd64 builds missing' },
      { code: 'PXE-01', severity: 'error', message: 'arm64 builds missing' },
    ];
    vi.mocked(assertIpxeBuilds).mockResolvedValueOnce(findings);
    const args = minimalArgs();

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');

    expect(getBootReadinessFindings()).toEqual(findings);
  });

  it('records discovery_images findings in the boot-readiness holder when sync is disabled', async () => {
    const findings: BootFinding[] = [{ code: 'PXE-06', severity: 'error', message: 'amd64 discovery image missing' }];
    vi.mocked(assertDiscoveryImages).mockResolvedValueOnce(findings);
    const args = minimalArgs();

    registerStartupTasks('job-1', args);
    await args.orchestrator.runBlockingTasks('job-1');

    expect(getBootReadinessFindings()).toEqual(findings);
  });
});

describe('zoneCryptoBootstrap', () => {
  it('stop closes the injected bootstrap cache', async () => {
    const closeCache = vi.fn(async () => undefined);
    const service = zoneCryptoBootstrap(
      { createBootstrap: () => ({ run: async () => undefined }), closeCache },
      makeLogger(),
    );

    await service.stop('job-1');

    expect(closeCache).toHaveBeenCalledTimes(1);
  });

  it('stop stays fail-soft when the cache close throws', async () => {
    const warn = vi.fn();
    const logger: StartupLogger = { ...makeLogger(), warn };
    const service = zoneCryptoBootstrap(
      {
        createBootstrap: () => ({ run: async () => undefined }),
        closeCache: async () => {
          throw new Error('redis gone');
        },
      },
      logger,
    );

    await expect(service.stop('job-1')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stop is a no-op when no cache closer is wired', async () => {
    const service = zoneCryptoBootstrap({ createBootstrap: () => ({ run: async () => undefined }) }, makeLogger());

    await expect(service.stop('job-1')).resolves.toBeUndefined();
  });

  describe('while zone crypto is required', () => {
    const REMINDER_TOKEN = 'reason=zone_crypto_required';

    function makeSpyLogger(): {
      logger: StartupLogger;
      warn: ReturnType<typeof vi.fn>;
      error: ReturnType<typeof vi.fn>;
    } {
      const warn = vi.fn();
      const error = vi.fn();
      return { logger: { ...makeLogger(), warn, error }, warn, error };
    }

    function reminderCount(error: ReturnType<typeof vi.fn>): number {
      return error.mock.calls.filter(([message]) => String(message).includes(REMINDER_TOKEN)).length;
    }

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      resetZoneCryptoConfigForTests();
      clearActiveZoneCryptoSnapshot();
    });

    it('retries the bootstrap 60s after each failed attempt while zone crypto is required', async () => {
      vi.useFakeTimers();
      const run = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      const createBootstrap = vi.fn(() => ({ run }));
      const service = zoneCryptoBootstrap(
        { createBootstrap, isRequired: () => true, isLoaded: () => false },
        makeLogger(),
      );

      const started = service.start('job-1');
      await vi.advanceTimersByTimeAsync(0);
      expect(createBootstrap).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(59_999);
      expect(createBootstrap).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(createBootstrap).toHaveBeenCalledTimes(2);
      await expect(started).resolves.toBeUndefined();
    });

    it('does not retry or remind when zone crypto is not required', async () => {
      vi.useFakeTimers();
      const { logger, error } = makeSpyLogger();
      const createBootstrap = vi.fn(() => ({ run: async () => false }));
      const service = zoneCryptoBootstrap({ createBootstrap }, logger);

      await service.start('job-1');
      await vi.advanceTimersByTimeAsync(120_000);

      expect(createBootstrap).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
    });

    it('retries after the bootstrap throws while zone crypto is required', async () => {
      const { logger, warn } = makeSpyLogger();
      const run = vi
        .fn<() => Promise<boolean>>()
        .mockRejectedValueOnce(new Error('redis gone'))
        .mockResolvedValueOnce(true);
      const createBootstrap = vi.fn(() => ({ run }));
      const service = zoneCryptoBootstrap(
        { createBootstrap, isRequired: () => true, isLoaded: () => false, retryDelayMs: 0 },
        logger,
      );

      await service.start('job-1');

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Zone crypto bootstrap task failed/), expect.anything());
      expect(createBootstrap).toHaveBeenCalledTimes(2);
    });

    it('treats only a true bootstrap result as loaded and retries on any other value', async () => {
      const run = vi.fn<() => Promise<unknown>>().mockResolvedValueOnce(1).mockResolvedValueOnce(true);
      const createBootstrap = vi.fn(() => ({ run }));
      const service = zoneCryptoBootstrap(
        { createBootstrap, isRequired: () => true, isLoaded: () => false, retryDelayMs: 0 },
        makeLogger(),
      );

      await service.start('job-1');

      expect(createBootstrap).toHaveBeenCalledTimes(2);
    });

    it('stop ends the bootstrap retry loop and the reminder', async () => {
      vi.useFakeTimers();
      const { logger, error } = makeSpyLogger();
      const createBootstrap = vi.fn(() => ({ run: async () => false }));
      const service = zoneCryptoBootstrap({ createBootstrap, isRequired: () => true, isLoaded: () => false }, logger);

      const started = service.start('job-1');
      await vi.advanceTimersByTimeAsync(0);
      await service.stop('job-1');
      const remindersAtStop = reminderCount(error);
      await vi.advanceTimersByTimeAsync(120_000);

      await expect(started).resolves.toBeUndefined();
      expect(createBootstrap).toHaveBeenCalledTimes(1);
      expect(reminderCount(error)).toBe(remindersAtStop);
    });

    it('stop during an in-flight attempt starts no further attempt and closes the cache only after it returns', async () => {
      vi.useFakeTimers();
      const { logger, error } = makeSpyLogger();
      let settleRun: (loaded: boolean) => void = () => {};
      const signals: Array<AbortSignal | undefined> = [];
      const createBootstrap = vi.fn((_jobId: string, signal?: AbortSignal) => {
        signals.push(signal);
        return {
          run: () =>
            new Promise<boolean>((resolve) => {
              settleRun = resolve;
            }),
        };
      });
      const closeCache = vi.fn(async () => undefined);
      const service = zoneCryptoBootstrap(
        { createBootstrap, closeCache, isRequired: () => true, isLoaded: () => false },
        logger,
      );

      const started = service.start('job-1');
      await vi.advanceTimersByTimeAsync(0);
      const stopped = service.stop('job-1');
      await vi.advanceTimersByTimeAsync(0);

      expect(signals[0]?.aborted).toBe(true);
      expect(closeCache).not.toHaveBeenCalled();

      settleRun(false);
      await stopped;
      await expect(started).resolves.toBeUndefined();
      const remindersAtStop = reminderCount(error);
      await vi.advanceTimersByTimeAsync(120_000);

      expect(closeCache).toHaveBeenCalledTimes(1);
      expect(createBootstrap).toHaveBeenCalledTimes(1);
      expect(reminderCount(error)).toBe(remindersAtStop);
    });

    it('stop returns after a bounded wait and the cache closes only once the in-flight attempt returns', async () => {
      vi.useFakeTimers();
      const { logger, warn } = makeSpyLogger();
      let settleRun: (loaded: boolean) => void = () => {};
      const closeCache = vi.fn(async () => undefined);
      const service = zoneCryptoBootstrap(
        {
          createBootstrap: () => ({
            run: () =>
              new Promise<boolean>((resolve) => {
                settleRun = resolve;
              }),
          }),
          closeCache,
          isRequired: () => true,
          isLoaded: () => false,
        },
        logger,
      );

      void service.start('job-1');
      await vi.advanceTimersByTimeAsync(0);
      const stopped = service.stop('job-1');
      await vi.advanceTimersByTimeAsync(ZONE_CRYPTO_BOOTSTRAP_STOP_WAIT_MS);
      await stopped;

      expect(closeCache).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('still running at stop'), expect.anything());

      settleRun(true);
      await vi.advanceTimersByTimeAsync(0);

      expect(closeCache).toHaveBeenCalledTimes(1);
    });

    it('logs the required-crypto reminder every 60s while zone crypto stays unloaded', async () => {
      vi.useFakeTimers();
      const { logger, error } = makeSpyLogger();
      let loaded = false;
      const service = zoneCryptoBootstrap(
        {
          createBootstrap: () => ({ run: () => new Promise<boolean>(() => {}) }),
          isRequired: () => true,
          isLoaded: () => loaded,
        },
        logger,
      );

      void service.start('job-1');
      await vi.advanceTimersByTimeAsync(0);
      expect(reminderCount(error)).toBe(0);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(reminderCount(error)).toBe(1);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(reminderCount(error)).toBe(2);

      loaded = true;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reminderCount(error)).toBe(2);

      const stopped = service.stop('job-1');
      await vi.advanceTimersByTimeAsync(ZONE_CRYPTO_BOOTSTRAP_STOP_WAIT_MS);
      await stopped;
    });

    it('does not log the required-crypto reminder when zone crypto loads on the first attempt', async () => {
      vi.useFakeTimers();
      const { logger, error } = makeSpyLogger();
      let loaded = false;
      const service = zoneCryptoBootstrap(
        {
          createBootstrap: () => ({
            run: async () => {
              loaded = true;
              return true;
            },
          }),
          isRequired: () => true,
          isLoaded: () => loaded,
        },
        logger,
      );

      await service.start('job-1');
      await vi.advanceTimersByTimeAsync(180_000);

      expect(reminderCount(error)).toBe(0);
    });

    it('does not log the reminder at bootstrap start', async () => {
      vi.useFakeTimers();
      const { logger, error } = makeSpyLogger();
      const service = zoneCryptoBootstrap(
        {
          createBootstrap: () => ({ run: () => new Promise<boolean>(() => {}) }),
          isRequired: () => true,
          isLoaded: () => false,
        },
        logger,
      );

      void service.start('job-1');
      await vi.advanceTimersByTimeAsync(0);

      expect(reminderCount(error)).toBe(0);

      const stopped = service.stop('job-1');
      await vi.advanceTimersByTimeAsync(ZONE_CRYPTO_BOOTSTRAP_STOP_WAIT_MS);
      await stopped;
    });

    it('a paused zone controller loads the restored cache on a later attempt and releases the job workers', async () => {
      vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
      vi.stubEnv('BROKKR_ZONE_ID', '00000000-0000-4000-8000-000000000001');
      vi.stubEnv('BROKKR_REGISTRATION_TOKEN', '');
      vi.stubEnv('ZONE_CRYPTO_POLL_TOTAL_TIMEOUT_SECONDS', '0.01');
      resetZoneCryptoConfigForTests();
      const { logger } = makeSpyLogger();
      const blob = zoneCryptoToCacheBlob({
        zonePriv: Buffer.alloc(KEY_SIZE, 1),
        zctrlLocalRoot: Buffer.alloc(KEY_SIZE, 2),
        zonePub: Buffer.alloc(KEY_SIZE, 3),
        hubPub: Buffer.alloc(KEY_SIZE, 4),
        enrolledAt: 1_730_000_000_000,
      }).toString('utf8');
      let restored = false;
      const deps = buildZoneCryptoBootstrapFactory({
        cacheFactory: () => ({
          secretGet: async () => (restored ? blob : null),
          secretSet: async () => false,
          acquireLock: async () => 'tok',
          releaseLock: async () => true,
        }),
        markerWriter: async () => {},
        markerExists: () => false,
        sleep: async () => {},
        logger,
      });
      const createBootstrap = vi.fn((jobId: string) => {
        if (createBootstrap.mock.calls.length === 2) restored = true;
        return deps.createBootstrap(jobId);
      });
      const active = whenZoneCryptoActive();

      await zoneCryptoBootstrap({ ...deps, createBootstrap, retryDelayMs: 0 }, logger).start('');

      await expect(active).resolves.toBeUndefined();
      expect(getActiveZoneCryptoSnapshot()).not.toBeNull();
      expect(createBootstrap).toHaveBeenCalledTimes(2);
    }, 10_000);
  });
});
