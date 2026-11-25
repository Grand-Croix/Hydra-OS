import type { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { describe, expect, it, type Mock, vi } from 'vitest';
import type { LoggerService } from '../../logger/logger.service';
import { RESTORE_IF_ABSENT_LUA, ZoneCryptoBackupService } from '../zone-crypto-backup.service';
import type { BridgeCryptoBackupRow, ZoneCryptoRepository } from '../zone-crypto.repository';

const ZONE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ZONE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BLOB = randomBytes(300).toString('base64');
const OTHER_BLOB = randomBytes(300).toString('base64');

const cacheKey = (zoneId: string) => `${zoneId}:zone_crypto`;
const lockKey = (zoneId: string) => `${zoneId}:lock:zone_crypto:bootstrap_lock`;

function build(opts: {
  rows: BridgeCryptoBackupRow[];
  redis?: Record<string, string>;
  restoreEnabled?: string;
  saved?: boolean;
  evalResult?: unknown;
  current?: BridgeCryptoBackupRow | null;
}) {
  const store = { ...opts.redis };
  const listZctrlCryptoBackups = vi.fn().mockResolvedValue(opts.rows);
  const saveZctrlCryptoBackup = vi.fn().mockResolvedValue(opts.saved ?? true);
  const findZctrlCryptoBackup = vi.fn(async (zoneId: string) =>
    opts.current === undefined ? (opts.rows.find((candidate) => candidate.zoneId === zoneId) ?? null) : opts.current,
  );
  const repository = {
    listZctrlCryptoBackups,
    saveZctrlCryptoBackup,
    findZctrlCryptoBackup,
  } as unknown as ZoneCryptoRepository;
  const mget = vi.fn(async (keys: string[]) => keys.map((key) => store[key] ?? null));
  const evalFn = vi.fn().mockResolvedValue(opts.evalResult ?? 1);
  const redis = { mget, eval: evalFn } as unknown as import('ioredis').default;
  const configService = {
    get: vi.fn((key: string) => (key === 'ZONE_CRYPTO_BACKUP_RESTORE_ENABLED' ? opts.restoreEnabled : undefined)),
  } as unknown as ConfigService;
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as LoggerService;
  const service = new ZoneCryptoBackupService(repository, redis, configService, logger);
  return { service, saveZctrlCryptoBackup, listZctrlCryptoBackups, findZctrlCryptoBackup, mget, evalFn, logger };
}

const row = (overrides: Partial<BridgeCryptoBackupRow> = {}): BridgeCryptoBackupRow => ({
  zoneId: ZONE_A,
  generation: 3,
  bridgeCryptoBlob: null,
  ...overrides,
});

describe('ZoneCryptoBackupService', () => {
  it('backs up a Redis value the database does not have yet', async () => {
    const { service, saveZctrlCryptoBackup, evalFn, logger } = build({
      rows: [row()],
      redis: { [cacheKey(ZONE_A)]: BLOB },
    });

    await service.handleCron();

    expect(saveZctrlCryptoBackup).toHaveBeenCalledWith({
      zoneId: ZONE_A,
      generation: 3,
      blob: BLOB,
      capturedAt: expect.any(Date),
    });
    expect(evalFn).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(`Backed up zone_crypto for zone ${ZONE_A}`);
  });

  it('replaces the backup when the zone controller wrote a different value', async () => {
    const { service, saveZctrlCryptoBackup, logger } = build({
      rows: [row({ bridgeCryptoBlob: OTHER_BLOB })],
      redis: { [cacheKey(ZONE_A)]: BLOB },
    });

    await service.handleCron();

    expect(saveZctrlCryptoBackup).toHaveBeenCalledWith(expect.objectContaining({ blob: BLOB, generation: 3 }));
    expect(logger.warn).toHaveBeenCalledWith(`zone_crypto for zone ${ZONE_A} changed in Redis; replaced the backup`);
  });

  it('does nothing when Redis and the backup agree', async () => {
    const { service, saveZctrlCryptoBackup, evalFn } = build({
      rows: [row({ bridgeCryptoBlob: BLOB })],
      redis: { [cacheKey(ZONE_A)]: BLOB },
    });

    await service.handleCron();

    expect(saveZctrlCryptoBackup).not.toHaveBeenCalled();
    expect(evalFn).not.toHaveBeenCalled();
  });

  it('does nothing when neither side has a value', async () => {
    const { service, saveZctrlCryptoBackup, evalFn } = build({ rows: [row()] });

    await service.handleCron();

    expect(saveZctrlCryptoBackup).not.toHaveBeenCalled();
    expect(evalFn).not.toHaveBeenCalled();
  });

  it('restores a backup Redis has lost through the guarded set-if-absent script', async () => {
    const { service, evalFn, saveZctrlCryptoBackup, findZctrlCryptoBackup, logger } = build({
      rows: [row({ bridgeCryptoBlob: BLOB })],
    });

    await service.handleCron();

    expect(findZctrlCryptoBackup).toHaveBeenCalledWith(ZONE_A);
    expect(evalFn.mock.calls).toEqual([[RESTORE_IF_ABSENT_LUA, 2, cacheKey(ZONE_A), lockKey(ZONE_A), BLOB]]);
    expect(findZctrlCryptoBackup.mock.invocationCallOrder[0]).toBeLessThan(evalFn.mock.invocationCallOrder[0]);
    expect(saveZctrlCryptoBackup).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      `zone_crypto was missing from Redis for zone ${ZONE_A}; restored it from the backup`,
    );
  });

  it('pins the restore script: lock check first, then a set-if-absent with no TTL', () => {
    expect(RESTORE_IF_ABSENT_LUA).toBe(
      [
        '',
        "if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end",
        "if redis.call('SET', KEYS[1], ARGV[1], 'NX') then return 1 end",
        'return 0',
        '',
      ].join('\n'),
    );
  });

  it.each([
    ['a re-enrollment committed after the snapshot', { zoneId: ZONE_A, generation: 4, bridgeCryptoBlob: null }],
    ['the backup changed after the snapshot', { zoneId: ZONE_A, generation: 3, bridgeCryptoBlob: OTHER_BLOB }],
    ['the enrollment is gone', null],
  ])('restores nothing when %s', async (_case, current) => {
    const { service, evalFn, logger } = build({ rows: [row({ bridgeCryptoBlob: BLOB })], current });

    await service.handleCron();

    expect(evalFn).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      `zone_crypto restore for zone ${ZONE_A} skipped: enrollment changed mid-reconcile`,
    );
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('never writes the backup ciphertext to a log', async () => {
    const runs = [
      build({ rows: [row()], redis: { [cacheKey(ZONE_A)]: BLOB } }),
      build({ rows: [row({ bridgeCryptoBlob: OTHER_BLOB })], redis: { [cacheKey(ZONE_A)]: BLOB } }),
      build({ rows: [row({ bridgeCryptoBlob: BLOB })] }),
      build({ rows: [row({ bridgeCryptoBlob: BLOB })], current: row({ generation: 4 }) }),
      build({ rows: [row({ bridgeCryptoBlob: BLOB })], restoreEnabled: 'false' }),
    ];
    runs[2]?.evalFn.mockRejectedValueOnce(new Error('NOSCRIPT'));

    for (const run of runs) await run.service.handleCron();

    const logged = JSON.stringify(
      runs.flatMap(({ logger }) =>
        [logger.log, logger.warn, logger.error, logger.debug].flatMap((fn) => vi.mocked(fn).mock.calls),
      ),
    );
    expect(logged).not.toContain(BLOB);
    expect(logged).not.toContain(OTHER_BLOB);
  });

  it('stays quiet when the script declines because the key or the lock appeared', async () => {
    const { service, evalFn, logger } = build({ rows: [row({ bridgeCryptoBlob: BLOB })], evalResult: 0 });

    await service.handleCron();

    expect(evalFn).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('neither captures nor restores while the zone controller holds the bootstrap lock', async () => {
    const enrolling = build({
      rows: [row({ bridgeCryptoBlob: OTHER_BLOB })],
      redis: { [cacheKey(ZONE_A)]: BLOB, [lockKey(ZONE_A)]: 'token' },
    });
    await enrolling.service.handleCron();
    expect(enrolling.saveZctrlCryptoBackup).not.toHaveBeenCalled();

    const restoring = build({ rows: [row({ bridgeCryptoBlob: BLOB })], redis: { [lockKey(ZONE_A)]: 'token' } });
    await restoring.service.handleCron();
    expect(restoring.evalFn).not.toHaveBeenCalled();
  });

  it('never restores when ZONE_CRYPTO_BACKUP_RESTORE_ENABLED is false, but still captures', async () => {
    const { service, evalFn, saveZctrlCryptoBackup } = build({
      rows: [row({ bridgeCryptoBlob: BLOB }), row({ zoneId: ZONE_B })],
      redis: { [cacheKey(ZONE_B)]: OTHER_BLOB },
      restoreEnabled: 'false',
    });

    await service.handleCron();

    expect(evalFn).not.toHaveBeenCalled();
    expect(saveZctrlCryptoBackup).toHaveBeenCalledWith(expect.objectContaining({ zoneId: ZONE_B, blob: OTHER_BLOB }));
  });

  it('refuses to back up a Redis value that is not an at-rest envelope', async () => {
    const { service, saveZctrlCryptoBackup, evalFn, logger } = build({
      rows: [row({ bridgeCryptoBlob: BLOB })],
      redis: { [cacheKey(ZONE_A)]: '{"zone_priv":"00"}' },
    });

    await service.handleCron();

    expect(saveZctrlCryptoBackup).not.toHaveBeenCalled();
    expect(evalFn).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining(`zone_crypto in Redis for zone ${ZONE_A}`));
  });

  it('logs nothing loud when the enrollment generation moved before the save', async () => {
    const { service, logger } = build({ rows: [row()], redis: { [cacheKey(ZONE_A)]: BLOB }, saved: false });

    await service.handleCron();

    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('keeps reconciling other zones when one zone fails', async () => {
    const { service, saveZctrlCryptoBackup, evalFn, logger } = build({
      rows: [row({ bridgeCryptoBlob: BLOB }), row({ zoneId: ZONE_B })],
      redis: { [cacheKey(ZONE_B)]: OTHER_BLOB },
    });
    evalFn.mockRejectedValueOnce(new Error('NOSCRIPT'));

    await service.handleCron();

    expect(logger.error).toHaveBeenCalledWith(`zone_crypto backup sync failed for zone ${ZONE_A}: NOSCRIPT`);
    expect(saveZctrlCryptoBackup).toHaveBeenCalledWith(expect.objectContaining({ zoneId: ZONE_B }));
  });

  it('reads Redis in batches of 250 zones', async () => {
    const rows = Array.from({ length: 501 }, (_, i) => row({ zoneId: `zone-${i}` }));
    const { service, mget } = build({ rows });

    await service.handleCron();

    expect(mget.mock.calls.map(([keys]) => keys.length)).toEqual([500, 500, 2]);
    expect(mget.mock.calls[0][0].slice(0, 2)).toEqual([cacheKey('zone-0'), lockKey('zone-0')]);
  });

  it('skips a run that overlaps one still in flight', async () => {
    const { service, listZctrlCryptoBackups, logger } = build({ rows: [] });
    let release: () => void = () => undefined;
    (listZctrlCryptoBackups as Mock).mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve([]))),
    );

    const first = service.handleCron();
    await service.handleCron();
    release();
    await first;

    expect(listZctrlCryptoBackups).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith('Skipping zone_crypto backup reconcile, previous run still in flight');
  });

  it('runs a reconcile at application bootstrap', async () => {
    const { service, listZctrlCryptoBackups } = build({ rows: [] });

    service.onApplicationBootstrap();
    await vi.waitFor(() => expect(listZctrlCryptoBackups).toHaveBeenCalledTimes(1));
  });
});
