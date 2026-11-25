import { beforeEach, describe, expect, it, vi } from 'vitest';

import { detectCipher } from '../cipher-detect.js';
import { createIpmiDevice } from '../device.js';
import type { IPMIResult } from '../result.js';
import { run } from '../transport.js';

vi.mock('../transport.js', () => ({
  run: vi.fn(),
}));

const mockedRun = vi.mocked(run);

function transportResult(ok: boolean): IPMIResult {
  return {
    ok,
    stdout: ok ? 'Chassis Power is on' : '',
    stderr: ok ? '' : 'Unable to establish IPMI v2 / RMCP+ session',
    returncode: ok ? 0 : 1,
    command: [],
    cipherUsed: null,
    durationMs: 5,
    timedOut: false,
  };
}

const device = createIpmiDevice({ ip: '10.1.2.3', username: 'admin', password: 'pw', jobId: 'job-1' });

beforeEach(() => {
  mockedRun.mockReset();
});

describe('detectCipher probing', () => {
  it('probes the default cipher list in order and returns the first working one', async () => {
    mockedRun.mockResolvedValueOnce(transportResult(false)).mockResolvedValueOnce(transportResult(true));

    const result = await detectCipher(device);

    expect(result).toEqual({ found: true, cipher: '3' });
    expect(mockedRun).toHaveBeenCalledTimes(2);

    const firstArgv = mockedRun.mock.calls[0]?.[0] ?? [];
    const secondArgv = mockedRun.mock.calls[1]?.[0] ?? [];
    expect(firstArgv).not.toContain('-C3');
    expect(firstArgv.slice(-2)).toEqual(['power', 'status']);
    expect(secondArgv).toContain('-C3');
    expect(mockedRun.mock.calls[1]?.[2]).toBe(15);
    expect(mockedRun.mock.calls[1]?.[3]).toEqual({ cipherUsed: '3', jobId: 'job-1' });
  });

  it('returns found=false when every probe fails', async () => {
    mockedRun.mockResolvedValue(transportResult(false));

    const result = await detectCipher(device);

    expect(result).toEqual({ found: false, cipher: null });
    expect(mockedRun).toHaveBeenCalledTimes(3);
    expect(mockedRun.mock.calls[2]?.[0]).toContain('-C17');
  });

  it('probes only the candidates it is given', async () => {
    mockedRun.mockResolvedValue(transportResult(false));

    await detectCipher(device, [17]);

    expect(mockedRun).toHaveBeenCalledTimes(1);
    expect(mockedRun.mock.calls[0]?.[0]).toContain('-C17');
  });
});
