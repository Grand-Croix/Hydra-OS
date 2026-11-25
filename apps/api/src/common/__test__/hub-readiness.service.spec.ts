import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HUB_READINESS_DATABASE,
  HUB_READINESS_PROBE_LIMIT_MS,
  HubReadinessService,
} from '../hub-readiness.service';

const READY = { httpStatus: 200, body: { status: 'ok' } };
const UNAVAILABLE = { httpStatus: 503, body: { status: 'unavailable' } };

describe('HubReadinessService', () => {
  const queryRaw = vi.fn();
  const disconnect = vi.fn();
  const warn = vi.fn();
  const log = vi.fn();
  let service: HubReadinessService;

  beforeEach(async () => {
    queryRaw.mockReset();
    disconnect.mockReset();
    warn.mockReset();
    log.mockReset();
    const moduleRef = await Test.createTestingModule({
      providers: [
        HubReadinessService,
        { provide: HUB_READINESS_DATABASE, useValue: { $queryRaw: queryRaw, $disconnect: disconnect } },
        { provide: `LoggerService${HubReadinessService.name}`, useValue: { warn, log } },
      ],
    }).compile();
    service = moduleRef.get(HubReadinessService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports ready with 200 when the database answers one query', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    await expect(service.check()).resolves.toEqual(READY);

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('reports unavailable with 503 and names the cause in one warning when the query fails', async () => {
    queryRaw.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'));

    await expect(service.check()).resolves.toEqual(UNAVAILABLE);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('connect ECONNREFUSED 10.0.0.5:5432'));
  });

  it('writes a driver error of several lines as one line that still names the cause', async () => {
    queryRaw.mockRejectedValue(
      new Error(
        "\nInvalid `prisma.$queryRaw()` invocation:\n\n\nCan't reach database server at `db.internal:5432`\n\nPlease make sure your database server is running.",
      ),
    );

    await service.check();

    expect(warn).toHaveBeenCalledTimes(1);
    const [line] = warn.mock.calls[0];
    expect(line).not.toMatch(/[\r\n]/);
    expect(line).toBe(
      "Hub is not ready: the database probe failed: Invalid `prisma.$queryRaw()` invocation: Can't reach database server at `db.internal:5432` Please make sure your database server is running.",
    );
  });

  it('reports unavailable with 503 when the client throws before it returns a promise', async () => {
    queryRaw.mockImplementation(() => {
      throw new Error('client is closed');
    });

    await expect(service.check()).resolves.toEqual(UNAVAILABLE);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('reports unavailable at the time limit when the query never settles', async () => {
    vi.useFakeTimers();
    queryRaw.mockReturnValue(new Promise(() => undefined));
    const settled = vi.fn();

    const check = service.check().then((result) => {
      settled(result);
      return result;
    });
    await vi.advanceTimersByTimeAsync(HUB_READINESS_PROBE_LIMIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith(UNAVAILABLE);
    await expect(check).resolves.toEqual(UNAVAILABLE);
    expect(HUB_READINESS_PROBE_LIMIT_MS).toBe(2000);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('2 s'));
  });

  it('adds no warning when the query fails after the time limit', async () => {
    vi.useFakeTimers();
    let failQuery: (reason: Error) => void = () => undefined;
    queryRaw.mockReturnValue(
      new Promise((_resolve, reject) => {
        failQuery = reject;
      }),
    );

    const check = service.check();
    await vi.advanceTimersByTimeAsync(HUB_READINESS_PROBE_LIMIT_MS);
    await expect(check).resolves.toEqual(UNAVAILABLE);
    failQuery(new Error('terminating connection due to administrator command'));
    await vi.advanceTimersByTimeAsync(0);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('leaves no timer behind after a query that answers', async () => {
    vi.useFakeTimers();
    queryRaw.mockResolvedValue([]);

    await service.check();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('runs one query for callers that arrive while a probe is in flight', async () => {
    let answer: (rows: unknown[]) => void = () => undefined;
    queryRaw.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const checks = [service.check(), service.check(), service.check()];
    await Promise.resolve();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    answer([]);

    await expect(Promise.all(checks)).resolves.toEqual([READY, READY, READY]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('runs one query for callers that loop on the path while the database hangs', async () => {
    vi.useFakeTimers();
    queryRaw.mockReturnValue(new Promise(() => undefined));

    const checks = Array.from({ length: 50 }, () => service.check());
    await vi.advanceTimersByTimeAsync(HUB_READINESS_PROBE_LIMIT_MS);

    await expect(Promise.all(checks)).resolves.toEqual(Array.from({ length: 50 }, () => UNAVAILABLE));
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts a new query for a caller that arrives after the probe has settled', async () => {
    queryRaw.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([]);

    await expect(service.check()).resolves.toEqual(UNAVAILABLE);
    await expect(service.check()).resolves.toEqual(READY);

    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('logs a change of state once and stays silent while the state repeats', async () => {
    queryRaw
      .mockRejectedValueOnce(new Error('first cause'))
      .mockRejectedValueOnce(new Error('second cause'))
      .mockRejectedValueOnce(new Error('third cause'))
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('fourth cause'));

    await service.check();
    await service.check();
    await service.check();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('first cause'));
    expect(log).not.toHaveBeenCalled();

    await service.check();
    await service.check();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('ready again'));
    expect(warn).toHaveBeenCalledTimes(1);

    await service.check();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('fourth cause'));
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('closes its connection when the application shuts down', async () => {
    await service.onApplicationShutdown();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
