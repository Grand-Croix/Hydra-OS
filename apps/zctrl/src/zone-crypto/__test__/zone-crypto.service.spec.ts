import { Test, TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KEY_SIZE } from '../auth-dh.types';
import { resetZoneCryptoConfigForTests } from '../zone-crypto.config';
import {
  ZoneCryptoService,
  ZoneCryptoSnapshot,
  clearActiveZoneCryptoSnapshot,
  isZoneCryptoBlocked,
  setActiveZoneCryptoSnapshot,
  whenZoneCryptoActive,
  zoneCryptoFromCacheBlob,
  zoneCryptoToCacheBlob,
} from '../zone-crypto.service';

function sampleState(enrolledAt = 1_730_000_000_000): ZoneCryptoSnapshot {
  return {
    zonePriv: Buffer.from(Array.from({ length: KEY_SIZE }, (_, b) => b)),
    zctrlLocalRoot: Buffer.alloc(KEY_SIZE, 7),
    zonePub: Buffer.from(Array.from({ length: KEY_SIZE }, (_, b) => (b + 1) % 256)),
    hubPub: Buffer.from(Array.from({ length: KEY_SIZE }, (_, b) => (b + 2) % 256)),
    enrolledAt,
  };
}

describe('zone-crypto cache blob serialisation', () => {
  it('produces canonical JSON: lex-sorted keys, no whitespace, hex-encoded keys, integer enrolled_at', () => {
    const state = sampleState();
    const blob = zoneCryptoToCacheBlob(state);
    expect(Buffer.isBuffer(blob)).toBe(true);

    const text = blob.toString('utf-8');
    expect(text.startsWith('{"bridge_local_root":')).toBe(true);
    expect(text).not.toContain(' ');
    expect(text).not.toContain(', ');
    expect(text).toContain(`"bridge_local_root":"${state.zctrlLocalRoot.toString('hex')}"`);
    expect(text).toContain(`"zone_priv":"${state.zonePriv.toString('hex')}"`);
    expect(text).toContain(`"zone_pub":"${state.zonePub.toString('hex')}"`);
    expect(text).toContain(`"hub_pub":"${state.hubPub.toString('hex')}"`);
  });

  it('keys appear in lex-sorted order', () => {
    const state = sampleState();
    const text = zoneCryptoToCacheBlob(state).toString('utf-8');

    const fields = ['bridge_local_root', 'enrolled_at', 'hub_pub', 'zone_priv', 'zone_pub'] as const;
    const positions = Object.fromEntries(fields.map((f) => [f, text.indexOf(`"${f}":`)]));
    expect(positions.bridge_local_root).toBeLessThan(positions.enrolled_at);
    expect(positions.enrolled_at).toBeLessThan(positions.hub_pub);
    expect(positions.hub_pub).toBeLessThan(positions.zone_priv);
    expect(positions.zone_priv).toBeLessThan(positions.zone_pub);
  });

  it('is byte-deterministic across encodings of the same state', () => {
    const state = sampleState();
    expect(zoneCryptoToCacheBlob(state).equals(zoneCryptoToCacheBlob(state))).toBe(true);
  });

  // Stored in Redis and mirrored to a host marker: a renamed field makes every provisioned spoke fail closed at boot.
  it('pins the exact stored field names', () => {
    const text = zoneCryptoToCacheBlob(sampleState()).toString('utf-8');
    expect(Object.keys(JSON.parse(text))).toEqual([
      'bridge_local_root',
      'enrolled_at',
      'hub_pub',
      'zone_priv',
      'zone_pub',
    ]);
  });
});

describe('zone-crypto cache blob parsing', () => {
  it('round-trip recovers state', () => {
    const state = sampleState();
    const recovered = zoneCryptoFromCacheBlob(zoneCryptoToCacheBlob(state));
    expect(recovered.zonePriv.equals(state.zonePriv)).toBe(true);
    expect(recovered.zctrlLocalRoot.equals(state.zctrlLocalRoot)).toBe(true);
    expect(recovered.zonePub.equals(state.zonePub)).toBe(true);
    expect(recovered.hubPub.equals(state.hubPub)).toBe(true);
    expect(recovered.enrolledAt).toBe(state.enrolledAt);
  });

  it('rejects non-JSON input', () => {
    expect(() => zoneCryptoFromCacheBlob(Buffer.from('not json'))).toThrow(/not valid JSON/);
  });

  it('rejects a JSON array (non-object root)', () => {
    expect(() => zoneCryptoFromCacheBlob(Buffer.from('["array", "not", "object"]'))).toThrow(/must be a JSON object/);
  });

  it.each(['zone_priv', 'zone_pub', 'hub_pub', 'bridge_local_root', 'enrolled_at'])(
    'rejects payload missing field %s',
    (missingField) => {
      const payload = JSON.parse(zoneCryptoToCacheBlob(sampleState()).toString('utf-8'));
      delete payload[missingField];
      expect(() => zoneCryptoFromCacheBlob(Buffer.from(JSON.stringify(payload), 'utf-8'))).toThrow();
    },
  );

  it.each(['zone_priv', 'zone_pub', 'hub_pub', 'bridge_local_root'])(
    'rejects non-string %s with "must be a hex string"',
    (keyField) => {
      const payload = JSON.parse(zoneCryptoToCacheBlob(sampleState()).toString('utf-8'));
      payload[keyField] = 123;
      expect(() => zoneCryptoFromCacheBlob(Buffer.from(JSON.stringify(payload), 'utf-8'))).toThrow(
        new RegExp(`${keyField} must be a hex string`),
      );
    },
  );

  it.each(['zone_priv', 'zone_pub', 'hub_pub', 'bridge_local_root'])(
    'rejects invalid hex in %s with "is not valid hex"',
    (keyField) => {
      const payload = JSON.parse(zoneCryptoToCacheBlob(sampleState()).toString('utf-8'));
      payload[keyField] = 'not-hex-zz';
      expect(() => zoneCryptoFromCacheBlob(Buffer.from(JSON.stringify(payload), 'utf-8'))).toThrow(
        new RegExp(`${keyField} is not valid hex`),
      );
    },
  );

  it.each(['zone_priv', 'zone_pub', 'hub_pub', 'bridge_local_root'])(
    'rejects %s of wrong length (16 bytes instead of 32)',
    (keyField) => {
      const payload = JSON.parse(zoneCryptoToCacheBlob(sampleState()).toString('utf-8'));
      payload[keyField] = '00'.repeat(16);
      expect(() => zoneCryptoFromCacheBlob(Buffer.from(JSON.stringify(payload), 'utf-8'))).toThrow(
        new RegExp(`${keyField} must be ${KEY_SIZE} bytes`),
      );
    },
  );

  it('rejects string enrolled_at', () => {
    const payload = JSON.parse(zoneCryptoToCacheBlob(sampleState()).toString('utf-8'));
    payload.enrolled_at = '1730000000000';
    expect(() => zoneCryptoFromCacheBlob(Buffer.from(JSON.stringify(payload), 'utf-8'))).toThrow(
      /enrolled_at must be int/,
    );
  });

  it('rejects bool enrolled_at', () => {
    const payload = JSON.parse(zoneCryptoToCacheBlob(sampleState()).toString('utf-8'));
    payload.enrolled_at = true;
    expect(() => zoneCryptoFromCacheBlob(Buffer.from(JSON.stringify(payload), 'utf-8'))).toThrow(
      /enrolled_at must be int/,
    );
  });
});

describe('ZoneCryptoService holder accessors', () => {
  let service: ZoneCryptoService;

  beforeEach(async () => {
    clearActiveZoneCryptoSnapshot();
    const module: TestingModule = await Test.createTestingModule({
      providers: [ZoneCryptoService],
    }).compile();
    service = module.get(ZoneCryptoService);
  });

  it('get returns null initially', () => {
    expect(service.get()).toBeNull();
  });

  it('set then get returns the same state', () => {
    const state = sampleState();
    service.set(state);
    expect(service.get()).toBe(state);
  });

  it('set is idempotent on reassignment (last write wins)', () => {
    const first = sampleState(1);
    const second = sampleState(2);
    service.set(first);
    service.set(second);
    expect(service.get()).toBe(second);
  });

  it('clear resets the holder to null', () => {
    service.set(sampleState());
    expect(service.get()).not.toBeNull();
    service.clear();
    expect(service.get()).toBeNull();
  });
});

describe('whenZoneCryptoActive', () => {
  afterEach(() => {
    clearActiveZoneCryptoSnapshot();
  });

  it('stays pending until setActiveZoneCryptoSnapshot is called', async () => {
    const active = whenZoneCryptoActive();

    await expect(Promise.race([active, Promise.resolve('pending')])).resolves.toBe('pending');

    setActiveZoneCryptoSnapshot(sampleState());

    await expect(active).resolves.toBeUndefined();
  });

  it('resolves every pending waiter when the snapshot is set', async () => {
    const waiters = [whenZoneCryptoActive(), whenZoneCryptoActive(), whenZoneCryptoActive()];

    setActiveZoneCryptoSnapshot(sampleState());

    await expect(Promise.all(waiters)).resolves.toEqual([undefined, undefined, undefined]);
  });

  it('drops pending waiters on clear so a later snapshot does not resolve them', async () => {
    const dropped = whenZoneCryptoActive();

    clearActiveZoneCryptoSnapshot();
    setActiveZoneCryptoSnapshot(sampleState());
    await new Promise((resolve) => setImmediate(resolve));

    await expect(Promise.race([dropped, Promise.resolve('pending')])).resolves.toBe('pending');
  });

  it('resolves immediately when a snapshot is already active', async () => {
    setActiveZoneCryptoSnapshot(sampleState());

    await expect(whenZoneCryptoActive()).resolves.toBeUndefined();
  });
});

describe('isZoneCryptoBlocked', () => {
  afterEach(() => {
    clearActiveZoneCryptoSnapshot();
    vi.unstubAllEnvs();
    resetZoneCryptoConfigForTests();
  });

  it('is blocked while zone crypto is required and no snapshot is loaded', () => {
    vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
    resetZoneCryptoConfigForTests();

    expect(isZoneCryptoBlocked()).toBe(true);

    setActiveZoneCryptoSnapshot(sampleState());

    expect(isZoneCryptoBlocked()).toBe(false);
  });

  it('judges the snapshot it is given instead of the process-wide one', () => {
    vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
    resetZoneCryptoConfigForTests();

    expect(isZoneCryptoBlocked(sampleState())).toBe(false);

    setActiveZoneCryptoSnapshot(sampleState());

    expect(isZoneCryptoBlocked(null)).toBe(true);
  });

  it('is never blocked when zone crypto is not required', () => {
    vi.stubEnv('BROKKR_HUB_URL', '');
    resetZoneCryptoConfigForTests();

    expect(isZoneCryptoBlocked()).toBe(false);
  });
});
