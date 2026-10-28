import { describe, expect, it, vi } from 'vitest';

import { buildLiveContactRecorder, buildLiveSessionRecorder } from '../live-contact.recorder.js';

const MAC = 'aa:bb:cc:dd:ee:01';
const NIL_DISCOVERY_ID = '00000000-0000-0000-0000-000000000000';

describe('buildLiveContactRecorder', () => {
  it('records live:contact:<ip> for a day when the chain rendered that address as a kernel ip', async () => {
    const exists = vi.fn(async (_key: string) => true);
    const set = vi.fn(async (_key: string, _value: string, _ttl?: number) => 'OK');
    const before = Date.now();

    await buildLiveContactRecorder({ exists, set })('10.20.30.40');

    expect(exists).toHaveBeenCalledWith('live:kernel-ip:10.20.30.40');
    const [key, value, ttl] = set.mock.calls[0] ?? [];
    expect(key).toBe('live:contact:10.20.30.40');
    expect(ttl).toBe(86_400);
    const parsed: unknown = JSON.parse(String(value));
    expect(parsed).toEqual({ atMs: expect.any(Number) });
    if (typeof parsed !== 'object' || parsed === null || !('atMs' in parsed)) throw new Error('no atMs');
    expect(parsed.atMs).toBeGreaterThanOrEqual(before);
  });

  it('records nothing for an address the bridge never rendered', async () => {
    const exists = vi.fn(async (_key: string) => false);
    const set = vi.fn(async () => 'OK');

    await buildLiveContactRecorder({ exists, set })('192.0.2.9');

    expect(set).not.toHaveBeenCalled();
  });
});

describe('buildLiveSessionRecorder', () => {
  it('records live:session:<mac> for a day when the bridge chained the discovery token mac', async () => {
    const exists = vi.fn(async (_key: string) => true);
    const set = vi.fn(async (_key: string, _value: string, _ttl?: number) => 'OK');
    const before = Date.now();

    await buildLiveSessionRecorder({ exists, set })(MAC, '10.0.1.50');

    expect(exists).toHaveBeenCalledWith(`ipxe:chain:${MAC}`);
    const [key, value, ttl] = set.mock.calls[0] ?? [];
    expect(key).toBe(`live:session:${MAC}`);
    expect(ttl).toBe(86_400);
    const parsed: unknown = JSON.parse(String(value));
    expect(parsed).toEqual({ atMs: expect.any(Number), peerIp: '10.0.1.50' });
    if (typeof parsed !== 'object' || parsed === null || !('atMs' in parsed)) throw new Error('no atMs');
    expect(parsed.atMs).toBeGreaterThanOrEqual(before);
  });

  it('canonicalizes the discovery id before keying', async () => {
    const exists = vi.fn(async (_key: string) => true);
    const set = vi.fn(async (_key: string, _value: string, _ttl?: number) => 'OK');

    await buildLiveSessionRecorder({ exists, set })('AA-BB-CC-DD-EE-01', null);

    expect(exists).toHaveBeenCalledWith(`ipxe:chain:${MAC}`);
    expect(set).toHaveBeenCalledWith(`live:session:${MAC}`, expect.stringContaining('"peerIp":null'), 86_400);
  });

  it('records nothing for the nil discovery id or a mac the bridge never chained', async () => {
    const exists = vi.fn(async (key: string) => key !== `ipxe:chain:${MAC}`);
    const set = vi.fn(async () => 'OK');
    const record = buildLiveSessionRecorder({ exists, set });

    await record(NIL_DISCOVERY_ID, '10.0.1.50');
    await record(MAC, '10.0.1.50');

    expect(exists).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
  });
});
